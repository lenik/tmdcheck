/* Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Lightweight GTK3 panel applet. The main editor remains a separate process.
 */
#define _GNU_SOURCE
#include <gtk/gtk.h>
#include <glib-unix.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <libintl.h>
#include <locale.h>
#include <signal.h>
#include <stdio.h>
#include <sys/stat.h>
#include <sys/file.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <sys/un.h>
#include <unistd.h>

#include "json.h"

#define _(s) gettext(s)
#define N_(s) (s)

typedef struct {
    GtkWidget *root;
    GtkWidget *button;
    GtkWidget *label;
    GtkWidget *popup;
    GtkWidget *content;
    gboolean mate;
} View;

typedef struct {
    char *request;
    gboolean background;
    J *response;
    char *raw;
} Job;

static GPtrArray *views;
static J *summary;
static char *last_raw;
static char *fixed_file;
static char *main_bin;
static GQueue queue = G_QUEUE_INIT;
static gboolean busy;
static gboolean registered;
static void *indicator;
static GtkWidget *indicator_menu;
static GtkStatusIcon *status_icon;
static gint64 last_offline;
static int lock_fd = -1;
static gboolean desktop_mode;
static GtkWidget *desktop_window;

static void (*ind_set_label)(void *, const char *, const char *);
static void (*ind_set_status)(void *, int);

static char *config_dir(void) {
    const char *xdg = g_getenv("XDG_CONFIG_HOME");
    if (xdg && *xdg) return g_build_filename(xdg, "tmdcheck", NULL);
    const char *home = g_getenv("HOME");
    if (home) return g_build_filename(home, ".config", "tmdcheck", NULL);
    return g_build_filename(".config", "tmdcheck", NULL);
}

static char *socket_path(void) {
    char *dir = config_dir();
    char *path = g_build_filename(dir, "panel.sock", NULL);
    g_free(dir);
    return path;
}

static char *find_main(void) {
    const char *env = g_getenv("TMDCHECK_BIN");
    if (env && *env) return g_strdup(env);
    char *exe = g_file_read_link("/proc/self/exe", NULL);
    if (exe) {
        char *dir = g_path_get_dirname(exe);
        char *candidate = g_build_filename(dir, "tmdcheck", NULL);
        g_free(dir);
        g_free(exe);
        if (g_file_test(candidate, G_FILE_TEST_IS_EXECUTABLE)) return candidate;
        g_free(candidate);
    }
    char *found = g_find_program_in_path("tmdcheck");
    return found ? found : g_strdup("tmdcheck");
}

/* Returns NULL if no running instance accepted the connection. */
static char *ipc(const char *request, gboolean *connected) {
    *connected = FALSE;
    char *path = socket_path();
    struct sockaddr_un addr;
    memset(&addr, 0, sizeof(addr));
    addr.sun_family = AF_UNIX;
    if (strlen(path) >= sizeof(addr.sun_path)) {
        g_free(path);
        return NULL;
    }
    strcpy(addr.sun_path, path);
    g_free(path);
    int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (fd < 0) return NULL;
    struct timeval tv = { .tv_sec = 12, .tv_usec = 0 };
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));
    if (connect(fd, (struct sockaddr *)&addr, sizeof(addr)) != 0) {
        close(fd);
        return NULL;
    }
    *connected = TRUE;
    size_t len = strlen(request), sent = 0;
    while (sent < len) {
        ssize_t n = send(fd, request + sent, len - sent, MSG_NOSIGNAL);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) {
            close(fd);
            return NULL;
        }
        sent += (size_t)n;
    }
    if (send(fd, "\n", 1, MSG_NOSIGNAL) < 0) {
        close(fd);
        return NULL;
    }
    GString *out = g_string_new(NULL);
    char buf[8192];
    for (;;) {
        ssize_t n = recv(fd, buf, sizeof(buf), 0);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) break;
        g_string_append_len(out, buf, n);
        if (memchr(buf, '\n', (size_t)n)) break;
    }
    close(fd);
    return g_string_free(out, FALSE);
}

static char *offline_summary(void) {
    char *argv[4];
    int n = 0;
    argv[n++] = main_bin;
    argv[n++] = "--panel-summary";
    if (fixed_file) argv[n++] = fixed_file;
    argv[n] = NULL;
    char *out = NULL;
    GError *err = NULL;
    if (!g_spawn_sync(NULL, argv, NULL, G_SPAWN_SEARCH_PATH | G_SPAWN_STDERR_TO_DEV_NULL,
                      NULL, NULL, &out, NULL, NULL, &err)) {
        g_clear_error(&err);
        g_free(out);
        return NULL;
    }
    return out;
}

static GString *request_begin(const char *action) {
    GString *s = g_string_new("{\"action\":");
    j_quote(s, action);
    return s;
}

static void add_str(GString *s, const char *key, const char *value) {
    g_string_append_c(s, ',');
    j_quote(s, key);
    g_string_append_c(s, ':');
    j_quote(s, value);
}

static void add_num(GString *s, const char *key, double value) {
    char buf[G_ASCII_DTOSTR_BUF_SIZE];
    g_string_append_c(s, ',');
    j_quote(s, key);
    g_string_append_c(s, ':');
    g_string_append(s, g_ascii_dtostr(buf, sizeof(buf), value));
}

static char *finish(GString *s) {
    g_string_append_c(s, '}');
    return g_string_free(s, FALSE);
}

static char *simple_request(const char *action) {
    return finish(request_begin(action));
}

static void pump(void);
static void render_all(void);

static void show_error(const char *message) {
    GtkWidget *d = gtk_message_dialog_new(NULL, GTK_DIALOG_MODAL, GTK_MESSAGE_ERROR,
                                          GTK_BUTTONS_CLOSE, "%s", message);
    gtk_window_set_title(GTK_WINDOW(d), "TMDCheck");
    gtk_dialog_run(GTK_DIALOG(d));
    gtk_widget_destroy(d);
}

static void worker(GTask *task, gpointer source, gpointer data, GCancellable *cancel) {
    (void)source;
    (void)cancel;
    Job *job = data;
    gboolean connected = FALSE;
    job->raw = ipc(job->request, &connected);
    if (!connected) {
        J *req = j_parse(job->request);
        if (strcmp(j_str(req, "action"), "summary") == 0) {
            job->raw = offline_summary();
        } else {
            job->raw = g_strdup("{\"ok\":false,\"offline\":true,\"error\":\"TMDCheck is not running\"}");
        }
        j_free(req);
    }
    if (!job->raw)
        job->raw = g_strdup("{\"ok\":false,\"error\":\"Cannot read tasks from TMDCheck\"}");
    job->response = j_parse(job->raw);
    g_task_return_boolean(task, TRUE);
}

static void job_free(gpointer data) {
    Job *job = data;
    g_free(job->request);
    g_free(job->raw);
    j_free(job->response);
    g_free(job);
}

static void completed(GObject *source, GAsyncResult *result, gpointer data) {
    (void)source;
    (void)data;
    Job *job = g_task_get_task_data(G_TASK(result));
    busy = FALSE;
    J *r = job->response;
    if (r && j_num(r, "ok")) {
        if (j_get(r, "tasks")) {
            if (!j_num(r, "running")) {
                registered = FALSE;
                last_offline = g_get_monotonic_time();
            }
            gboolean changed = g_strcmp0(last_raw, job->raw) != 0;
            if (changed) {
                j_free(summary);
                summary = r;
                job->response = NULL;
                g_free(last_raw);
                last_raw = g_strdup(job->raw);
                render_all();
            }
        }
    } else if (!job->background) {
        const char *msg = r ? j_str(r, "error") : "";
        char *copy = g_strdup(*msg ? msg : _("Cannot read tasks from TMDCheck"));
        pump();
        show_error(copy);
        g_free(copy);
        return;
    }
    pump();
}

static void pump(void) {
    if (busy) return;
    Job *job = g_queue_pop_head(&queue);
    if (!job) return;
    busy = TRUE;
    GTask *task = g_task_new(NULL, NULL, completed, NULL);
    g_task_set_task_data(task, job, job_free);
    g_task_run_in_thread(task, worker);
    g_object_unref(task);
}

static void enqueue(char *request, gboolean background) {
    Job *job = g_new0(Job, 1);
    job->request = request;
    job->background = background;
    g_queue_push_tail(&queue, job);
    pump();
}

static void refresh(void) {
    if (busy || !g_queue_is_empty(&queue)) return;
    if (summary && j_num(summary, "running") && !registered) {
        registered = TRUE;
        enqueue(simple_request("register"), TRUE);
    }
    enqueue(simple_request("summary"), TRUE);
}

static gboolean tick(gpointer data) {
    (void)data;
    if (summary && !j_num(summary, "running")) {
        /* Check cheaply whether the editor started before spawning an offline query. */
        char *path = socket_path();
        gboolean exists = g_file_test(path, G_FILE_TEST_EXISTS);
        g_free(path);
        if (!exists && g_get_monotonic_time() - last_offline < 10 * G_USEC_PER_SEC)
            return G_SOURCE_CONTINUE;
        if (exists) {
            /* A stale socket may remain after a crash. */
            static int stale_ticks;
            if (++stale_ticks % 5 != 0) {
                int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
                struct sockaddr_un addr;
                memset(&addr, 0, sizeof(addr));
                addr.sun_family = AF_UNIX;
                char *p = socket_path();
                gboolean alive = FALSE;
                if (fd >= 0 && strlen(p) < sizeof(addr.sun_path)) {
                    strcpy(addr.sun_path, p);
                    alive = connect(fd, (struct sockaddr *)&addr, sizeof(addr)) == 0;
                }
                if (fd >= 0) close(fd);
                g_free(p);
                if (!alive) return G_SOURCE_CONTINUE;
            }
        }
    }
    refresh();
    return G_SOURCE_CONTINUE;
}

static void launch_main(const char *layout) {
    GPtrArray *args = g_ptr_array_new();
    g_ptr_array_add(args, main_bin);
    g_ptr_array_add(args, "--layout");
    g_ptr_array_add(args, (gpointer)layout);
    const char *file = fixed_file;
    if (!file && summary && *j_str(summary, "path")) file = j_str(summary, "path");
    if (file) {
        g_ptr_array_add(args, (gpointer)file);
    }
    g_ptr_array_add(args, NULL);
    GError *err = NULL;
    if (!g_spawn_async(NULL, (char **)args->pdata, NULL,
                       G_SPAWN_SEARCH_PATH | G_SPAWN_STDOUT_TO_DEV_NULL,
                       NULL, NULL, NULL, &err)) {
        show_error(err->message);
        g_clear_error(&err);
    }
    g_ptr_array_unref(args);
}

static void hide_popups(void) {
    for (guint i = 0; views && i < views->len; i++) {
        View *v = g_ptr_array_index(views, i);
        if (desktop_mode && v->popup == desktop_window) continue;
        if (v->popup) gtk_widget_hide(v->popup);
    }
}

static void open_layout(View *v, const char *layout) {
    gboolean running = summary && j_num(summary, "running");
    hide_popups();
    if (!running) {
        launch_main(layout);
        return;
    }
    GString *s = request_begin("show");
    add_str(s, "layout", layout);
    if (strcmp(layout, "panel") == 0) {
        int x = 0, y = 0;
        GdkDisplay *display = gdk_display_get_default();
        GdkSeat *seat = display ? gdk_display_get_default_seat(display) : NULL;
        GdkDevice *pointer = seat ? gdk_seat_get_pointer(seat) : NULL;
        if (pointer) gdk_device_get_position(pointer, NULL, &x, &y);
        if (v && v->root && gtk_widget_get_realized(v->root)) {
            GdkWindow *w = gtk_widget_get_window(v->root);
            if (w) {
                gdk_window_get_origin(w, &x, &y);
                x += gtk_widget_get_allocated_width(v->root) / 2;
                y += gtk_widget_get_allocated_height(v->root) / 2;
            }
        }
        add_num(s, "x", x);
        add_num(s, "y", y);
    }
    enqueue(finish(s), FALSE);
}

typedef struct {
    View *view;
    char *value;
    char *raw;
    double line;
    double tab;
} Action;

static void action_free(gpointer data, GClosure *closure) {
    (void)closure;
    Action *a = data;
    g_free(a->value);
    g_free(a->raw);
    g_free(a);
}

static Action *action_new(View *v, const char *value) {
    Action *a = g_new0(Action, 1);
    a->view = v;
    a->value = g_strdup(value);
    return a;
}

static void on_layout(GtkWidget *w, gpointer data) {
    (void)w;
    Action *a = data;
    open_layout(a->view, a->value);
}

static void on_toggle(GtkToggleButton *b, gpointer data) {
    (void)b;
    Action *a = data;
    GString *s = request_begin("toggle");
    add_num(s, "tab", a->tab);
    add_num(s, "line", a->line);
    add_str(s, "raw", a->raw);
    enqueue(finish(s), FALSE);
    /* Force a redraw even if the server returns the same summary after an error. */
    g_clear_pointer(&last_raw, g_free);
}

static void on_select(GtkWidget *w, gpointer data) {
    (void)w;
    Action *a = data;
    GString *s = request_begin("select");
    add_num(s, "tab", a->tab);
    enqueue(finish(s), FALSE);
}

static void on_recent(GtkWidget *w, gpointer data) {
    (void)w;
    Action *a = data;
    if (summary && j_num(summary, "running")) {
        GString *s = request_begin("open");
        add_str(s, "path", a->value);
        enqueue(finish(s), FALSE);
    } else {
        g_free(fixed_file);
        fixed_file = g_strdup(a->value);
        g_clear_pointer(&last_raw, g_free);
        enqueue(simple_request("summary"), FALSE);
    }
}

static void quit_indicator(void) {
    if (summary && j_num(summary, "running")) {
        gboolean connected;
        char *req = simple_request("unregister");
        g_free(ipc(req, &connected));
        g_free(req);
    }
    gtk_main_quit();
}

static void on_command(GtkWidget *w, gpointer data) {
    (void)w;
    const char *cmd = data;
    if (strcmp(cmd, "close-applet") == 0) {
        quit_indicator();
    } else if (summary && j_num(summary, "running")) {
        hide_popups();
        enqueue(simple_request(cmd), FALSE);
    }
}

static void connect_action(GtkWidget *w, const char *signal, GCallback cb, Action *a) {
    g_signal_connect_data(w, signal, cb, a, action_free, 0);
}

static GtkWidget *menu_item(GtkWidget *menu, const char *label) {
    GtkWidget *item = gtk_menu_item_new_with_label(label);
    gtk_menu_shell_append(GTK_MENU_SHELL(menu), item);
    return item;
}

static void clear_container(GtkWidget *container) {
    GList *children = gtk_container_get_children(GTK_CONTAINER(container));
    for (GList *l = children; l; l = l->next) gtk_widget_destroy(GTK_WIDGET(l->data));
    g_list_free(children);
}

static char *task_label(J *t) {
    const char *text = j_str(t, "text");
    const char *due = j_str(t, "due");
    return *due ? g_strdup_printf("%s  (%s)", text, due) : g_strdup(text);
}

static char *progress_text(void) {
    if (!summary) return g_strdup("TMDCheck");
    return g_strdup_printf(_("%d pending · %d/%d completed"),
                           (int)j_num(summary, "open"),
                           (int)j_num(summary, "done"),
                           (int)j_num(summary, "total"));
}

static const struct {
    const char *name;
    const char *label;
} layouts[] = {
    { "editor", N_("Open Editor") },
    { "applet", N_("Floating Applet") },
    { "desktop", N_("Desktop Widget") },
    { "panel", N_("Panel Popup") },
    { "compiz", N_("Compiz Widget") },
};

static void add_documents(GtkWidget *menu, View *v) {
    J *tabs = j_get(summary, "tabs");
    for (guint i = 0; i < j_len(tabs); i++) {
        J *t = j_at(tabs, i);
        GtkWidget *item = gtk_check_menu_item_new_with_label(j_str(t, "title"));
        gtk_check_menu_item_set_active(GTK_CHECK_MENU_ITEM(item),
                                       j_num(t, "id") == j_num(summary, "tab"));
        gtk_menu_shell_append(GTK_MENU_SHELL(menu), item);
        Action *a = action_new(v, NULL);
        a->tab = j_num(t, "id");
        connect_action(item, "activate", G_CALLBACK(on_select), a);
    }
    J *recents = j_get(summary, "recents");
    gboolean separated = FALSE;
    for (guint i = 0; i < j_len(recents) && i < 8; i++) {
        J *r = j_at(recents, i);
        if (r->type != J_STR) continue;
        if (strcmp(r->str, j_str(summary, "path")) == 0) continue;
        if (!separated && j_len(tabs)) {
            gtk_menu_shell_append(GTK_MENU_SHELL(menu), gtk_separator_menu_item_new());
        }
        separated = TRUE;
        char *base = g_path_get_basename(r->str);
        GtkWidget *item = menu_item(menu, base);
        g_free(base);
        gtk_widget_set_tooltip_text(item, r->str);
        connect_action(item, "activate", G_CALLBACK(on_recent), action_new(v, r->str));
    }
}

static void fill_menu(GtkWidget *menu, View *v, gboolean tasks) {
    clear_container(menu);
    if (tasks) {
        GtkWidget *title = menu_item(menu, summary ? j_str(summary, "title") : "TMDCheck");
        gtk_widget_set_sensitive(title, FALSE);
        char *progress = progress_text();
        GtkWidget *p = menu_item(menu, progress);
        g_free(progress);
        gtk_widget_set_sensitive(p, FALSE);
        gtk_menu_shell_append(GTK_MENU_SHELL(menu), gtk_separator_menu_item_new());

        J *list = j_get(summary, "tasks");
        guint shown = 0;
        for (guint i = 0; i < j_len(list) && shown < 12; i++) {
            J *t = j_at(list, i);
            if (strcmp(j_str(t, "state"), "open") != 0) continue;
            char *label = task_label(t);
            GtkWidget *item = gtk_check_menu_item_new_with_label(label);
            g_free(label);
            gtk_menu_shell_append(GTK_MENU_SHELL(menu), item);
            if (j_num(summary, "running")) {
                Action *a = action_new(v, NULL);
                a->line = j_num(t, "line");
                a->tab = j_num(summary, "tab");
                a->raw = g_strdup(j_str(t, "raw"));
                connect_action(item, "toggled", G_CALLBACK(on_toggle), a);
            } else {
                connect_action(item, "activate", G_CALLBACK(on_layout), action_new(v, "editor"));
            }
            shown++;
        }
        gtk_menu_shell_append(GTK_MENU_SHELL(menu), gtk_separator_menu_item_new());
    }
    for (guint i = 0; i < G_N_ELEMENTS(layouts); i++) {
        GtkWidget *item = menu_item(menu, _(layouts[i].label));
        connect_action(item, "activate", G_CALLBACK(on_layout), action_new(v, layouts[i].name));
    }
    GtkWidget *docs = menu_item(menu, _("Switch Document"));
    GtkWidget *sub = gtk_menu_new();
    add_documents(sub, v);
    gtk_menu_item_set_submenu(GTK_MENU_ITEM(docs), sub);

    gtk_menu_shell_append(GTK_MENU_SHELL(menu), gtk_separator_menu_item_new());
    GtkWidget *hide = menu_item(menu, _("Hide Window"));
    g_signal_connect(hide, "activate", G_CALLBACK(on_command), "hide");
    GtkWidget *quit = menu_item(menu, _("Quit TMDCheck"));
    g_signal_connect(quit, "activate", G_CALLBACK(on_command), "quit");
    if (!v || desktop_mode) {
        GtkWidget *close = menu_item(menu, _("Close Panel Applet"));
        g_signal_connect(close, "activate", G_CALLBACK(on_command), "close-applet");
    }
    gtk_widget_show_all(menu);
}

static GtkWidget *left_label(const char *text) {
    GtkWidget *l = gtk_label_new(text);
    gtk_label_set_xalign(GTK_LABEL(l), 0);
    gtk_label_set_ellipsize(GTK_LABEL(l), PANGO_ELLIPSIZE_END);
    return l;
}

static void render_popup(View *v) {
    if (!v->content) return;
    clear_container(v->content);

    GtkWidget *title = left_label(summary ? j_str(summary, "title") : "TMDCheck");
    PangoAttrList *attrs = pango_attr_list_new();
    pango_attr_list_insert(attrs, pango_attr_weight_new(PANGO_WEIGHT_BOLD));
    pango_attr_list_insert(attrs, pango_attr_scale_new(1.15));
    gtk_label_set_attributes(GTK_LABEL(title), attrs);
    pango_attr_list_unref(attrs);
    gtk_box_pack_start(GTK_BOX(v->content), title, FALSE, FALSE, 0);

    char *progress = progress_text();
    gtk_box_pack_start(GTK_BOX(v->content), left_label(progress), FALSE, FALSE, 0);
    g_free(progress);

    double total = j_num(summary, "total");
    GtkWidget *bar = gtk_progress_bar_new();
    gtk_progress_bar_set_fraction(GTK_PROGRESS_BAR(bar),
                                  total > 0 ? j_num(summary, "done") / total : 0);
    gtk_box_pack_start(GTK_BOX(v->content), bar, FALSE, FALSE, 0);

    if (j_num(summary, "conflict")) {
        GtkWidget *warning = left_label(_("File changed on disk. Reload or keep editing."));
        gtk_box_pack_start(GTK_BOX(v->content), warning, FALSE, FALSE, 0);
    }

    GtkWidget *scroll = gtk_scrolled_window_new(NULL, NULL);
    gtk_scrolled_window_set_policy(GTK_SCROLLED_WINDOW(scroll), GTK_POLICY_NEVER, GTK_POLICY_AUTOMATIC);
    gtk_scrolled_window_set_propagate_natural_height(GTK_SCROLLED_WINDOW(scroll), TRUE);
    gtk_scrolled_window_set_max_content_height(GTK_SCROLLED_WINDOW(scroll), 320);
    GtkWidget *listbox = gtk_box_new(GTK_ORIENTATION_VERTICAL, 2);
    gtk_container_add(GTK_CONTAINER(scroll), listbox);

    J *list = j_get(summary, "tasks");
    guint shown = 0;
    for (int pass = 0; pass < 2; pass++) {
        for (guint i = 0; i < j_len(list) && shown < 100; i++) {
            J *t = j_at(list, i);
            const char *state = j_str(t, "state");
            gboolean open = strcmp(state, "open") == 0;
            if ((pass == 0) != open) continue;
            GtkWidget *check = gtk_check_button_new();
            char *label = task_label(t);
            GtkWidget *l = left_label(label);
            gtk_widget_set_tooltip_text(check, label);
            g_free(label);
            gtk_container_add(GTK_CONTAINER(check), l);
            gtk_toggle_button_set_active(GTK_TOGGLE_BUTTON(check), !open);
            if (j_num(summary, "running")) {
                Action *a = action_new(v, NULL);
                a->line = j_num(t, "line");
                a->tab = j_num(summary, "tab");
                a->raw = g_strdup(j_str(t, "raw"));
                connect_action(check, "toggled", G_CALLBACK(on_toggle), a);
            } else {
                gtk_widget_set_sensitive(check, FALSE);
            }
            gtk_box_pack_start(GTK_BOX(listbox), check, FALSE, FALSE, 0);
            shown++;
        }
    }
    if (!shown)
        gtk_box_pack_start(GTK_BOX(listbox), left_label(_("No tasks")), FALSE, FALSE, 8);
    gtk_box_pack_start(GTK_BOX(v->content), scroll, TRUE, TRUE, 0);

    GtkWidget *buttons = gtk_box_new(GTK_ORIENTATION_HORIZONTAL, 4);
    GtkWidget *editor = gtk_button_new_with_label(_("Open Editor"));
    connect_action(editor, "clicked", G_CALLBACK(on_layout), action_new(v, "editor"));
    gtk_box_pack_start(GTK_BOX(buttons), editor, TRUE, TRUE, 0);

    GtkWidget *more = gtk_menu_button_new();
    gtk_button_set_label(GTK_BUTTON(more), _("More"));
    GtkWidget *menu = gtk_menu_new();
    fill_menu(menu, v, FALSE);
    gtk_menu_button_set_popup(GTK_MENU_BUTTON(more), menu);
    gtk_box_pack_start(GTK_BOX(buttons), more, FALSE, FALSE, 0);
    gtk_box_pack_start(GTK_BOX(v->content), buttons, FALSE, FALSE, 0);
    gtk_widget_show_all(v->content);
}

static void render_all(void) {
    char *count = summary
        ? g_strdup_printf("%d", (int)j_num(summary, "open"))
        : g_strdup("…");
    char *progress = progress_text();
    char *tip = g_strdup_printf("TMDCheck — %s\n%s",
                                summary ? j_str(summary, "title") : "", progress);
    for (guint i = 0; views && i < views->len; i++) {
        View *v = g_ptr_array_index(views, i);
        if (v->label) gtk_label_set_text(GTK_LABEL(v->label), count);
        if (v->button) gtk_widget_set_tooltip_text(v->button, tip);
        if (v->popup && gtk_widget_get_visible(v->popup)) render_popup(v);
    }
    if (indicator) {
        if (ind_set_label) ind_set_label(indicator, count, "999");
        fill_menu(indicator_menu, NULL, TRUE);
    }
    if (status_icon) gtk_status_icon_set_tooltip_text(status_icon, tip);
    g_free(count);
    g_free(progress);
    g_free(tip);
}

static gboolean popup_focus_out(GtkWidget *w, GdkEventFocus *e, gpointer data) {
    (void)e;
    (void)data;
    gtk_widget_hide(w);
    return FALSE;
}

static gboolean popup_key(GtkWidget *w, GdkEventKey *e, gpointer data) {
    (void)data;
    if (e->keyval == GDK_KEY_Escape) {
        gtk_widget_hide(w);
        return TRUE;
    }
    return FALSE;
}

static gboolean popup_delete(GtkWidget *w, GdkEvent *e, gpointer data) {
    (void)e;
    (void)data;
    gtk_widget_hide(w);
    return TRUE;
}

static void show_popup(View *v) {
    if (!v->popup) {
        v->popup = gtk_window_new(GTK_WINDOW_TOPLEVEL);
        gtk_window_set_title(GTK_WINDOW(v->popup), "TMDCheck");
        gtk_window_set_role(GTK_WINDOW(v->popup), "tmdcheck-panel-applet");
        gtk_window_set_decorated(GTK_WINDOW(v->popup), FALSE);
        gtk_window_set_skip_taskbar_hint(GTK_WINDOW(v->popup), TRUE);
        gtk_window_set_skip_pager_hint(GTK_WINDOW(v->popup), TRUE);
        gtk_window_set_keep_above(GTK_WINDOW(v->popup), TRUE);
        gtk_window_set_type_hint(GTK_WINDOW(v->popup), GDK_WINDOW_TYPE_HINT_UTILITY);
        gtk_window_set_default_size(GTK_WINDOW(v->popup), 340, -1);
        gtk_widget_set_size_request(v->popup, 340, -1);
        v->content = gtk_box_new(GTK_ORIENTATION_VERTICAL, 8);
        gtk_container_set_border_width(GTK_CONTAINER(v->content), 12);
        gtk_container_add(GTK_CONTAINER(v->popup), v->content);
        g_signal_connect(v->popup, "focus-out-event", G_CALLBACK(popup_focus_out), v);
        g_signal_connect(v->popup, "key-press-event", G_CALLBACK(popup_key), v);
        g_signal_connect(v->popup, "delete-event", G_CALLBACK(popup_delete), v);
    }
    if (gtk_widget_get_visible(v->popup)) {
        gtk_widget_hide(v->popup);
        return;
    }
    render_popup(v);
    gtk_widget_show_all(v->popup);

    GdkDisplay *display = gdk_display_get_default();
    int x = 0, y = 0;
    GdkWindow *w = gtk_widget_get_window(v->root);
    if (w) {
        gdk_window_get_origin(w, &x, &y);
        x += gtk_widget_get_allocated_width(v->root) / 2;
        y += gtk_widget_get_allocated_height(v->root) / 2;
    }
    GdkMonitor *monitor = gdk_display_get_monitor_at_point(display, x, y);
    GdkRectangle area = { 0, 0, 1280, 800 };
    if (monitor) gdk_monitor_get_workarea(monitor, &area);
    GtkRequisition req;
    gtk_widget_get_preferred_size(v->popup, NULL, &req);
    int px = CLAMP(x - req.width / 2, area.x, MAX(area.x, area.x + area.width - req.width));
    int py = y < area.y + area.height / 2 ? y + 16 : y - req.height - 16;
    py = CLAMP(py, area.y, MAX(area.y, area.y + area.height - req.height));
    gtk_window_move(GTK_WINDOW(v->popup), px, py);
    gtk_window_present(GTK_WINDOW(v->popup));
    refresh();
}

static void on_clicked(GtkButton *b, gpointer data) {
    (void)b;
    show_popup(data);
}

static gboolean on_button(GtkWidget *w, GdkEventButton *e, gpointer data) {
    View *v = data;
    (void)w;
    if (e->type == GDK_BUTTON_PRESS && e->button == 3 && !v->mate) {
        GtkWidget *menu = gtk_menu_new();
        fill_menu(menu, v, FALSE);
        g_signal_connect_swapped(menu, "selection-done", G_CALLBACK(gtk_widget_destroy), menu);
        gtk_menu_popup_at_pointer(GTK_MENU(menu), (GdkEvent *)e);
        return TRUE;
    }
    return FALSE;
}

static void on_view_destroy(GtkWidget *w, gpointer data) {
    (void)w;
    View *v = data;
    g_ptr_array_remove(views, v);
    if (v->popup) gtk_widget_destroy(v->popup);
    g_free(v);
}

static View *create_view(GtkWidget *root, gboolean mate) {
    if (!views) views = g_ptr_array_new();
    View *v = g_new0(View, 1);
    v->root = root;
    v->mate = mate;
    v->button = gtk_button_new();
    gtk_button_set_relief(GTK_BUTTON(v->button), GTK_RELIEF_NONE);
    GtkWidget *box = gtk_box_new(GTK_ORIENTATION_HORIZONTAL, 4);
    GtkWidget *icon = gtk_image_new_from_icon_name("tmdcheck", GTK_ICON_SIZE_MENU);
    if (!gtk_icon_theme_has_icon(gtk_icon_theme_get_default(), "tmdcheck"))
        gtk_image_set_from_icon_name(GTK_IMAGE(icon), "checkbox-checked-symbolic", GTK_ICON_SIZE_MENU);
    v->label = gtk_label_new("…");
    gtk_box_pack_start(GTK_BOX(box), icon, FALSE, FALSE, 0);
    gtk_box_pack_start(GTK_BOX(box), v->label, FALSE, FALSE, 0);
    gtk_container_add(GTK_CONTAINER(v->button), box);
    gtk_container_add(GTK_CONTAINER(root), v->button);
    g_signal_connect(v->button, "clicked", G_CALLBACK(on_clicked), v);
    g_signal_connect(v->button, "button-press-event", G_CALLBACK(on_button), v);
    g_signal_connect(root, "destroy", G_CALLBACK(on_view_destroy), v);
    g_ptr_array_add(views, v);
    gtk_widget_show_all(root);
    return v;
}

/* libmatepanelapplet is loaded at runtime so the same binary works on desktops
 * without MATE. */
typedef gboolean (*MateCallback)(GtkWidget *, const char *, gpointer);

static void *mate_lib;

static void on_mate_action(GtkAction *action, gpointer data) {
    (void)action;
    Action *a = data;
    open_layout(a->view, a->value);
}

static gboolean mate_fill(GtkWidget *applet, const char *iid, gpointer data) {
    (void)data;
    if (iid && !g_str_has_suffix(iid, "TmdcheckApplet")) return FALSE;
    View *v = create_view(applet, TRUE);
    void (*setup)(GtkWidget *, const char *, GtkActionGroup *);
    *(void **)(&setup) = dlsym(mate_lib, "mate_panel_applet_setup_menu");
    if (setup) {
        GtkActionGroup *group = gtk_action_group_new("TmdcheckActions");
        /* MATE inserts these menu items into its own popup definition. */
        GString *xml = g_string_new(NULL);
        for (guint i = 0; i < G_N_ELEMENTS(layouts); i++) {
            GtkAction *action = gtk_action_new(layouts[i].name, _(layouts[i].label), NULL, NULL);
            g_signal_connect_data(action, "activate", G_CALLBACK(on_mate_action),
                                  action_new(v, layouts[i].name), action_free, 0);
            gtk_action_group_add_action(group, action);
            g_object_unref(action);
            g_string_append_printf(xml, "<menuitem name='%s' action='%s'/>", layouts[i].name, layouts[i].name);
        }
        setup(applet, xml->str, group);
        g_string_free(xml, TRUE);
        /* The applet owns the group for as long as it exists. */
        g_object_set_data_full(G_OBJECT(applet), "tmdcheck-actions", group, g_object_unref);
    }
    render_all();
    return TRUE;
}

static void status_activate(GtkStatusIcon *icon, gpointer data) {
    (void)icon;
    (void)data;
    open_layout(NULL, "panel");
}

static void status_popup(GtkStatusIcon *icon, guint button, guint time, gpointer data) {
    (void)data;
    fill_menu(indicator_menu, NULL, TRUE);
    gtk_menu_popup(GTK_MENU(indicator_menu), NULL, NULL,
                   gtk_status_icon_position_menu, icon, button, time);
}

static gboolean indicator_host_available(void) {
    GDBusConnection *bus = g_bus_get_sync(G_BUS_TYPE_SESSION, NULL, NULL);
    if (!bus) return FALSE;
    GVariant *r = g_dbus_connection_call_sync(
        bus, "org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
        "NameHasOwner", g_variant_new("(s)", "org.kde.StatusNotifierWatcher"),
        G_VARIANT_TYPE("(b)"), G_DBUS_CALL_FLAGS_NONE, 1000, NULL, NULL);
    gboolean owned = FALSE;
    if (r) {
        g_variant_get(r, "(b)", &owned);
        g_variant_unref(r);
    }
    g_object_unref(bus);
    return owned;
}

static void create_indicator(void) {
    indicator_menu = gtk_menu_new();
    g_object_ref_sink(indicator_menu);
    const char *icon = gtk_icon_theme_has_icon(gtk_icon_theme_get_default(), "tmdcheck")
        ? "tmdcheck" : "checkbox-checked-symbolic";

    if (indicator_host_available()) {
        void *lib = dlopen("libayatana-appindicator3.so.1", RTLD_NOW | RTLD_LOCAL);
        if (!lib) lib = dlopen("libappindicator3.so.1", RTLD_NOW | RTLD_LOCAL);
        if (lib) {
            void *(*create)(const char *, const char *, int);
            void (*set_menu)(void *, GtkWidget *);
            *(void **)(&create) = dlsym(lib, "app_indicator_new");
            *(void **)(&set_menu) = dlsym(lib, "app_indicator_set_menu");
            *(void **)(&ind_set_label) = dlsym(lib, "app_indicator_set_label");
            *(void **)(&ind_set_status) = dlsym(lib, "app_indicator_set_status");
            if (create && set_menu && ind_set_status) {
                indicator = create("tmdcheck-panel", icon, 0);
                if (indicator) {
                    fill_menu(indicator_menu, NULL, TRUE);
                    set_menu(indicator, indicator_menu);
                    ind_set_status(indicator, 1);
                    return;
                }
            }
        }
    }
    status_icon = gtk_status_icon_new_from_icon_name(icon);
    gtk_status_icon_set_title(status_icon, "TMDCheck");
    g_signal_connect(status_icon, "activate", G_CALLBACK(status_activate), NULL);
    g_signal_connect(status_icon, "popup-menu", G_CALLBACK(status_popup), NULL);
    gtk_status_icon_set_visible(status_icon, TRUE);
}

static gboolean acquire_lock(void) {
    char *dir = config_dir();
    g_mkdir_with_parents(dir, 0700);
    char *path = g_build_filename(dir, "panel.lock", NULL);
    g_free(dir);
    lock_fd = open(path, O_RDWR | O_CREAT | O_CLOEXEC, 0600);
    g_free(path);
    if (lock_fd < 0) return TRUE;
    if (flock(lock_fd, LOCK_EX | LOCK_NB) != 0) return FALSE;
    return TRUE;
}

static void init_locale(void) {
    setlocale(LC_ALL, "");
    const char *dir = g_getenv("TMDCHECK_LOCALEDIR");
    bindtextdomain("tmdcheck", dir && *dir ? dir : TMDCHECK_LOCALEDIR);
    bind_textdomain_codeset("tmdcheck", "UTF-8");
    textdomain("tmdcheck");
}

static void create_compact(void) {
    GtkWidget *window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
    gtk_window_set_title(GTK_WINDOW(window), "TMDCheck");
    gtk_window_set_role(GTK_WINDOW(window), "tmdcheck-panel-applet");
    gtk_window_set_decorated(GTK_WINDOW(window), FALSE);
    gtk_window_set_skip_taskbar_hint(GTK_WINDOW(window), TRUE);
    gtk_window_set_skip_pager_hint(GTK_WINDOW(window), TRUE);
    gtk_window_set_keep_above(GTK_WINDOW(window), TRUE);
    gtk_window_set_type_hint(GTK_WINDOW(window), GDK_WINDOW_TYPE_HINT_UTILITY);
    gtk_window_set_focus_on_map(GTK_WINDOW(window), FALSE);
    create_view(window, FALSE);
    g_signal_connect(window, "destroy", G_CALLBACK(gtk_main_quit), NULL);
    GdkMonitor *m = gdk_display_get_primary_monitor(gdk_display_get_default());
    if (!m) m = gdk_display_get_monitor(gdk_display_get_default(), 0);
    if (m) {
        GdkRectangle a;
        gdk_monitor_get_workarea(m, &a);
        gtk_window_move(GTK_WINDOW(window), a.x + a.width - 100, a.y);
    }
    gtk_widget_show_all(window);
    render_all();
}

/* Keep the applet reachable on desktops without a system tray. */
static gboolean check_tray(gpointer data) {
    (void)data;
    if (status_icon && !gtk_status_icon_is_embedded(status_icon)) {
        gtk_status_icon_set_visible(status_icon, FALSE);
        g_clear_object(&status_icon);
        create_compact();
    }
    return G_SOURCE_REMOVE;
}

static gboolean show_desktop_panel(gpointer data) {
    (void)data;
    if (desktop_window) {
        gtk_window_deiconify(GTK_WINDOW(desktop_window));
        gtk_widget_show_all(desktop_window);
        gtk_window_stick(GTK_WINDOW(desktop_window));
        gtk_window_set_keep_above(GTK_WINDOW(desktop_window), TRUE);
        refresh();
    }
    return G_SOURCE_CONTINUE;
}

static gboolean desktop_restore(gpointer data) {
    show_desktop_panel(data);
    return G_SOURCE_REMOVE;
}

static gboolean desktop_state(GtkWidget *w, GdkEventWindowState *e, gpointer data) {
    (void)w;
    (void)data;
    if ((e->changed_mask & GDK_WINDOW_STATE_ICONIFIED) &&
        (e->new_window_state & GDK_WINDOW_STATE_ICONIFIED))
        g_idle_add(desktop_restore, NULL);
    return FALSE;
}

static gboolean desktop_delete(GtkWidget *w, GdkEvent *e, gpointer data) {
    (void)w;
    (void)e;
    (void)data;
    quit_indicator();
    return TRUE;
}

static void desktop_close(GtkButton *b, gpointer data) {
    (void)b;
    (void)data;
    quit_indicator();
}

static gboolean desktop_drag(GtkWidget *w, GdkEventButton *e, gpointer data) {
    (void)w;
    View *v = data;
    if (e->type == GDK_BUTTON_PRESS && e->button == 1) {
        gtk_window_begin_move_drag(GTK_WINDOW(v->root), e->button,
                                   (int)e->x_root, (int)e->y_root, e->time);
        return TRUE;
    }
    return on_button(v->root, e, v);
}

static void create_desktop_panel(void) {
    GtkWidget *window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
    desktop_window = window;
    gtk_window_set_title(GTK_WINDOW(window), "TMDCheck");
    gtk_window_set_role(GTK_WINDOW(window), "tmdcheck-panel-applet");
    gtk_window_set_decorated(GTK_WINDOW(window), FALSE);
    gtk_window_set_skip_taskbar_hint(GTK_WINDOW(window), TRUE);
    gtk_window_set_skip_pager_hint(GTK_WINDOW(window), TRUE);
    gtk_window_set_keep_above(GTK_WINDOW(window), TRUE);
    gtk_window_set_type_hint(GTK_WINDOW(window), GDK_WINDOW_TYPE_HINT_NORMAL);
    gtk_window_set_focus_on_map(GTK_WINDOW(window), FALSE);
    gtk_window_set_default_size(GTK_WINDOW(window), 340, 400);
    gtk_widget_set_size_request(window, 340, -1);
    gtk_window_stick(GTK_WINDOW(window));

    View *v = g_new0(View, 1);
    v->root = window;
    v->popup = window;
    GtkWidget *outer = gtk_box_new(GTK_ORIENTATION_VERTICAL, 0);
    gtk_container_add(GTK_CONTAINER(window), outer);

    GtkWidget *header = gtk_box_new(GTK_ORIENTATION_HORIZONTAL, 4);
    gtk_container_set_border_width(GTK_CONTAINER(header), 4);
    GtkWidget *drag = gtk_event_box_new();
    gtk_container_add(GTK_CONTAINER(drag), left_label("TMDCheck"));
    gtk_widget_add_events(drag, GDK_BUTTON_PRESS_MASK);
    g_signal_connect(drag, "button-press-event", G_CALLBACK(desktop_drag), v);
    gtk_box_pack_start(GTK_BOX(header), drag, TRUE, TRUE, 4);
    GtkWidget *close = gtk_button_new_from_icon_name("window-close-symbolic", GTK_ICON_SIZE_MENU);
    gtk_button_set_relief(GTK_BUTTON(close), GTK_RELIEF_NONE);
    gtk_widget_set_tooltip_text(close, _("Close Panel Applet"));
    g_signal_connect(close, "clicked", G_CALLBACK(desktop_close), NULL);
    gtk_box_pack_end(GTK_BOX(header), close, FALSE, FALSE, 0);
    gtk_box_pack_start(GTK_BOX(outer), header, FALSE, FALSE, 0);
    gtk_box_pack_start(GTK_BOX(outer), gtk_separator_new(GTK_ORIENTATION_HORIZONTAL), FALSE, FALSE, 0);

    v->content = gtk_box_new(GTK_ORIENTATION_VERTICAL, 8);
    gtk_container_set_border_width(GTK_CONTAINER(v->content), 12);
    gtk_box_pack_start(GTK_BOX(outer), v->content, TRUE, TRUE, 0);
    g_ptr_array_add(views, v);

    g_signal_connect(window, "delete-event", G_CALLBACK(desktop_delete), NULL);
    g_signal_connect(window, "window-state-event", G_CALLBACK(desktop_state), NULL);
    g_signal_connect(window, "destroy", G_CALLBACK(gtk_main_quit), NULL);

    GdkDisplay *display = gdk_display_get_default();
    GdkMonitor *m = gdk_display_get_primary_monitor(display);
    if (!m) m = gdk_display_get_monitor(display, 0);
    if (m) {
        GdkRectangle a;
        gdk_monitor_get_workarea(m, &a);
        gtk_window_move(GTK_WINDOW(window), a.x + MAX(0, a.width - 360), a.y + 20);
    }
    render_popup(v);
    gtk_widget_show_all(window);
    g_unix_signal_add(SIGUSR1, show_desktop_panel, NULL);
}

/* Replace a tray indicator or compact applet left by an earlier launch. */
static gboolean acquire_desktop_lock(void) {
    if (acquire_lock()) return TRUE;
    struct stat lock_stat;
    if (lock_fd < 0 || fstat(lock_fd, &lock_stat) != 0) return FALSE;

    GDir *proc = g_dir_open("/proc", 0, NULL);
    if (!proc) return FALSE;
    const char *name;
    int owner = 0;
    gboolean owner_desktop = FALSE;
    while ((name = g_dir_read_name(proc))) {
        char *end = NULL;
        long pid = strtol(name, &end, 10);
        if (!end || *end || pid <= 1 || pid == getpid()) continue;
        char *base = g_build_filename("/proc", name, NULL);
        struct stat ps;
        if (stat(base, &ps) != 0 || ps.st_uid != getuid()) {
            g_free(base);
            continue;
        }
        char *cmdpath = g_build_filename(base, "cmdline", NULL);
        char *cmd = NULL;
        gsize len = 0;
        gboolean is_panel = FALSE, is_desktop = FALSE;
        if (g_file_get_contents(cmdpath, &cmd, &len, NULL) && len) {
            char *exe = g_path_get_basename(cmd);
            is_panel = strcmp(exe, "tmdcheck-panel") == 0;
            g_free(exe);
            for (gsize i = strlen(cmd) + 1; is_panel && i < len; i += strlen(cmd + i) + 1) {
                if (strcmp(cmd + i, "--") == 0) break;
                if (strcmp(cmd + i, "--desktop") == 0) is_desktop = TRUE;
                if (strcmp(cmd + i, "--mate") == 0 || strcmp(cmd + i, "--dump") == 0)
                    is_panel = FALSE;
            }
        }
        g_free(cmd);
        g_free(cmdpath);
        if (is_panel) {
            char *fdpath = g_build_filename(base, "fd", NULL);
            GDir *fds = g_dir_open(fdpath, 0, NULL);
            if (fds) {
                const char *fd;
                while ((fd = g_dir_read_name(fds))) {
                    char *full = g_build_filename(fdpath, fd, NULL);
                    struct stat st;
                    gboolean same = stat(full, &st) == 0 &&
                                    st.st_dev == lock_stat.st_dev &&
                                    st.st_ino == lock_stat.st_ino;
                    g_free(full);
                    if (same) {
                        owner = (int)pid;
                        owner_desktop = is_desktop;
                        break;
                    }
                }
                g_dir_close(fds);
            }
            g_free(fdpath);
        }
        g_free(base);
        if (owner) break;
    }
    g_dir_close(proc);

    if (owner && owner_desktop) {
        kill(owner, SIGUSR1);
        return FALSE;
    }
    if (owner) kill(owner, SIGTERM);
    for (int i = 0; i < 30; i++) {
        if (flock(lock_fd, LOCK_EX | LOCK_NB) == 0) return TRUE;
        g_usleep(100000);
    }
    return FALSE;
}

int main(int argc, char **argv) {
    gboolean mate = FALSE, compact = FALSE, dump = FALSE;
    init_locale();
    main_bin = find_main();

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--mate") == 0) mate = TRUE;
        else if (strcmp(argv[i], "--indicator") == 0) mate = FALSE;
        else if (strcmp(argv[i], "--compact") == 0) compact = TRUE;
        else if (strcmp(argv[i], "--desktop") == 0) desktop_mode = TRUE;
        else if (strcmp(argv[i], "--dump") == 0) dump = TRUE;
        else if (strcmp(argv[i], "--help") == 0 || strcmp(argv[i], "-h") == 0) {
            puts("Usage: tmdcheck-panel [--desktop | --indicator | --mate | --compact | --dump] [FILE]");
            return 0;
        } else if (strcmp(argv[i], "--") == 0) {
            if (i + 1 < argc) fixed_file = g_canonicalize_filename(argv[i + 1], NULL);
            break;
        } else if (argv[i][0] == '-') {
            fprintf(stderr, "tmdcheck-panel: unknown option %s\n", argv[i]);
            return 1;
        } else {
            fixed_file = g_canonicalize_filename(argv[i], NULL);
        }
    }

    if (dump) {
        gboolean connected;
        char *out = ipc("{\"action\":\"summary\"}", &connected);
        if (!connected) out = offline_summary();
        if (!out) return 1;
        fputs(out, stdout);
        if (!g_str_has_suffix(out, "\n")) fputc('\n', stdout);
        g_free(out);
        return 0;
    }

    if (!mate && !(desktop_mode ? acquire_desktop_lock() : acquire_lock())) return 0;

    gtk_init(&argc, &argv);
    views = g_ptr_array_new();
    g_timeout_add_seconds(2, tick, NULL);
    refresh();

    if (mate) {
        mate_lib = dlopen("libmate-panel-applet-4.so.1", RTLD_NOW | RTLD_LOCAL);
        if (!mate_lib) {
            fprintf(stderr, "tmdcheck-panel: libmate-panel-applet-4 is not installed\n");
            return 1;
        }
        int (*factory)(const char *, gboolean, GType, MateCallback, gpointer);
        GType (*type)(void);
        *(void **)(&factory) = dlsym(mate_lib, "mate_panel_applet_factory_main");
        *(void **)(&type) = dlsym(mate_lib, "mate_panel_applet_get_type");
        if (!factory || !type) {
            fprintf(stderr, "tmdcheck-panel: incompatible libmate-panel-applet-4\n");
            return 1;
        }
        return factory("TmdcheckAppletFactory", TRUE, type(), mate_fill, NULL);
    }

    if (desktop_mode) {
        create_desktop_panel();
    } else if (compact) {
        create_compact();
    } else {
        create_indicator();
        if (status_icon) g_timeout_add_seconds(3, check_tray, NULL);
    }
    gtk_main();
    return 0;
}
