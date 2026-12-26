/* Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
#ifndef TMDCHECK_PANEL_JSON_H
#define TMDCHECK_PANEL_JSON_H

#include <glib.h>
#include <stdlib.h>
#include <string.h>

typedef enum { J_NULL, J_BOOL, J_NUM, J_STR, J_ARR, J_OBJ } JType;

typedef struct J {
    JType type;
    char *key;
    char *str;
    double num;
    GPtrArray *items;
} J;

static void j_free(J *j) {
    if (!j) return;
    if (j->items) g_ptr_array_unref(j->items);
    g_free(j->key);
    g_free(j->str);
    g_free(j);
}

static void j_ws(const char **p) {
    while (**p == ' ' || **p == '\n' || **p == '\r' || **p == '\t') (*p)++;
}

static int j_hex(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

static int j_u16(const char **p) {
    int v = 0;
    for (int i = 0; i < 4; i++) {
        int h = j_hex(**p);
        if (h < 0) return -1;
        v = v * 16 + h;
        (*p)++;
    }
    return v;
}

static char *j_string(const char **p) {
    if (**p != '"') return NULL;
    (*p)++;
    GString *s = g_string_new(NULL);
    while (**p && **p != '"') {
        unsigned char c = (unsigned char)**p;
        (*p)++;
        if (c != '\\') {
            g_string_append_c(s, (char)c);
            continue;
        }
        char e = **p;
        if (!e) goto fail;
        (*p)++;
        switch (e) {
        case '"': g_string_append_c(s, '"'); break;
        case '\\': g_string_append_c(s, '\\'); break;
        case '/': g_string_append_c(s, '/'); break;
        case 'b': g_string_append_c(s, '\b'); break;
        case 'f': g_string_append_c(s, '\f'); break;
        case 'n': g_string_append_c(s, '\n'); break;
        case 'r': g_string_append_c(s, '\r'); break;
        case 't': g_string_append_c(s, '\t'); break;
        case 'u': {
            int u = j_u16(p);
            if (u < 0) goto fail;
            gunichar ch = (gunichar)u;
            if (u >= 0xD800 && u <= 0xDBFF && (*p)[0] == '\\' && (*p)[1] == 'u') {
                const char *q = *p + 2;
                int lo = j_u16(&q);
                if (lo >= 0xDC00 && lo <= 0xDFFF) {
                    ch = 0x10000 + ((u - 0xD800) << 10) + (lo - 0xDC00);
                    *p = q;
                }
            }
            if (!g_unichar_validate(ch)) ch = 0xFFFD;
            g_string_append_unichar(s, ch);
            break;
        }
        default: goto fail;
        }
    }
    if (**p != '"') goto fail;
    (*p)++;
    return g_string_free(s, FALSE);
fail:
    g_string_free(s, TRUE);
    return NULL;
}

static J *j_parse_value(const char **p, int depth) {
    j_ws(p);
    if (depth > 64) return NULL;
    J *j = g_new0(J, 1);
    char c = **p;
    if (c == '{' || c == '[') {
        char end = c == '{' ? '}' : ']';
        j->type = c == '{' ? J_OBJ : J_ARR;
        j->items = g_ptr_array_new_with_free_func((GDestroyNotify)j_free);
        (*p)++;
        j_ws(p);
        if (**p == end) {
            (*p)++;
            return j;
        }
        for (;;) {
            char *key = NULL;
            if (c == '{') {
                j_ws(p);
                key = j_string(p);
                if (!key) goto fail;
                j_ws(p);
                if (**p != ':') {
                    g_free(key);
                    goto fail;
                }
                (*p)++;
            }
            J *v = j_parse_value(p, depth + 1);
            if (!v) {
                g_free(key);
                goto fail;
            }
            v->key = key;
            g_ptr_array_add(j->items, v);
            j_ws(p);
            if (**p == ',') {
                (*p)++;
                continue;
            }
            if (**p == end) {
                (*p)++;
                return j;
            }
            goto fail;
        }
    }
    if (c == '"') {
        j->type = J_STR;
        j->str = j_string(p);
        if (!j->str) goto fail;
        return j;
    }
    if (g_str_has_prefix(*p, "true")) {
        j->type = J_BOOL;
        j->num = 1;
        *p += 4;
        return j;
    }
    if (g_str_has_prefix(*p, "false")) {
        j->type = J_BOOL;
        *p += 5;
        return j;
    }
    if (g_str_has_prefix(*p, "null")) {
        *p += 4;
        return j;
    }
    char *end = NULL;
    double n = g_ascii_strtod(*p, &end);
    if (end && end != *p) {
        j->type = J_NUM;
        j->num = n;
        *p = end;
        return j;
    }
fail:
    j_free(j);
    return NULL;
}

static J *j_parse(const char *text) {
    if (!text) return NULL;
    const char *p = text;
    J *j = j_parse_value(&p, 0);
    j_ws(&p);
    if (j && *p) {
        j_free(j);
        return NULL;
    }
    return j;
}

static J *j_get(J *j, const char *key) {
    if (!j || j->type != J_OBJ) return NULL;
    for (guint i = 0; i < j->items->len; i++) {
        J *v = g_ptr_array_index(j->items, i);
        if (v->key && strcmp(v->key, key) == 0) return v;
    }
    return NULL;
}

static const char *j_str(J *j, const char *key) {
    J *v = j_get(j, key);
    return v && v->type == J_STR ? v->str : "";
}

static double j_num(J *j, const char *key) {
    J *v = j_get(j, key);
    return v && (v->type == J_NUM || v->type == J_BOOL) ? v->num : 0;
}

static guint j_len(J *j) {
    return j && j->type == J_ARR ? j->items->len : 0;
}

static J *j_at(J *j, guint i) {
    return g_ptr_array_index(j->items, i);
}

static void j_quote(GString *s, const char *text) {
    g_string_append_c(s, '"');
    for (const unsigned char *p = (const unsigned char *)(text ? text : ""); *p; p++) {
        switch (*p) {
        case '"': g_string_append(s, "\\\""); break;
        case '\\': g_string_append(s, "\\\\"); break;
        case '\n': g_string_append(s, "\\n"); break;
        case '\r': g_string_append(s, "\\r"); break;
        case '\t': g_string_append(s, "\\t"); break;
        default:
            if (*p < 0x20) g_string_append_printf(s, "\\u%04x", *p);
            else g_string_append_c(s, (char)*p);
        }
    }
    g_string_append_c(s, '"');
}
#endif
