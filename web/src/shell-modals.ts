export const EXTRA_MODALS_HTML = `
    <div class="modal" id="alert-modal" hidden>
      <div class="dialog alert-dialog">
        <h2 id="alert-title"></h2>
        <p id="alert-body"></p>
        <div class="dialog-actions">
          <button type="button" id="alert-cancel" hidden>Cancel</button>
          <button type="button" class="primary" id="alert-ok">OK</button>
        </div>
      </div>
    </div>
    <div class="modal" id="recover-modal" hidden>
      <div class="dialog alert-dialog">
        <h2 id="recover-title"></h2>
        <p id="recover-desc"></p>
        <ul class="recover-list" id="recover-list"></ul>
        <div class="dialog-actions">
          <button type="button" id="recover-discard"></button>
          <button type="button" class="primary" id="recover-ok"></button>
        </div>
      </div>
    </div>
    <div class="modal" id="quit-modal" hidden>
      <div class="dialog alert-dialog">
        <h2 id="quit-title"></h2>
        <p id="quit-desc"></p>
        <ul class="recover-list" id="quit-list"></ul>
        <div class="dialog-actions">
          <button type="button" id="quit-discard"></button>
          <button type="button" id="quit-cancel"></button>
          <button type="button" class="primary" id="quit-save"></button>
        </div>
      </div>
    </div>
    <div class="search-float" id="search-modal" hidden>
      <form class="dialog search-dialog" id="search-form">
        <div class="search-head" id="search-drag">
          <span class="search-title" id="search-title"></span>
          <span class="search-count" id="search-count">0 / 0</span>
        </div>
        <div class="search-row">
          <input type="text" name="query" placeholder="Find text..." />
          <button type="button" class="search-tog" id="btn-case-sens" aria-pressed="false" title="Match Case (Alt+C)"><svg viewBox="0 0 16 16" width="16" height="16"><text x="1.5" y="12" font-size="10.5" font-weight="600" fill="currentColor" font-family="sans-serif">Aa</text></svg></button>
          <button type="button" class="search-tog" id="btn-use-regex" aria-pressed="false" title="Regular Expression (Alt+E)"><svg viewBox="0 0 16 16" width="16" height="16"><circle cx="4" cy="11.5" r="1.4" fill="currentColor"/><path d="M10.5 3.5v6M7.9 5l5.2 3M13.1 5l-5.2 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></button>
        </div>
        <div class="search-row">
          <select name="task_state">
            <option value="any">Any line</option>
            <option value="task">Any task</option>
            <option value="open">Open [ ]</option>
            <option value="done">Done [x]</option>
            <option value="closed">Closed [-]</option>
            <option value="canceled">Canceled [/]</option>
          </select>
          <select name="task_flag">
            <option value="any">Any flag</option>
            <option value="private">Private {.private}</option>
            <option value="scheduled">Scheduled</option>
            <option value="unscheduled">Unscheduled</option>
          </select>
        </div>
        <div id="search-replace-box" hidden>
          <div class="search-row">
            <input type="text" name="replace_text" placeholder="Replace with..." />
          </div>
          <div class="search-row">
            <select name="set_state">
              <option value="keep">State: Keep</option>
              <option value="open">State: Open [ ]</option>
              <option value="done">State: Done [x]</option>
              <option value="closed">State: Closed [-]</option>
              <option value="canceled">State: Canceled [/]</option>
            </select>
            <select name="set_flag">
              <option value="keep">Flag: Keep</option>
              <option value="add-private">Add {.private}</option>
              <option value="rm-private">Remove {.private}</option>
              <option value="clear-sched">Clear schedule</option>
            </select>
          </div>
        </div>
        <div class="search-actions">
          <button type="submit" class="primary" data-act="search-next" title="Find Next (Alt+F)"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg><span><u>F</u>ind</span></button>
          <button type="button" data-act="search-prev" title="Find Backward (Alt+B)"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5 5.5 8 10 12.5"/></svg><span><u>B</u>ackward</span></button>
          <button type="button" data-act="search-replace" id="btn-search-replace" title="Replace (Alt+R)"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h8l-2-2"/><path d="M13 11H5l2 2"/></svg><span><u>R</u>eplace</span></button>
          <button type="button" data-act="search-replace-all" id="btn-search-replace-all" title="Replace All (Alt+A)"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5h9l-2-2"/><path d="M13.5 9h-9l2 2"/><path d="M4.5 13.5h7"/></svg><span>Replace <u>A</u>ll</span></button>
          <button type="button" data-act="search-close" title="Close (Esc)"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="m4 4 8 8M12 4 4 12"/></svg><span>Close</span></button>
        </div>
      </form>
    </div>
    <div class="modal" id="palette-modal" hidden>
      <div class="dialog palette-dialog">
        <input type="text" id="palette-input" class="palette-input" placeholder="Jump to file, #heading, @task, or >command…" autocomplete="off" />
        <div class="palette-list" id="palette-list"></div>
      </div>
    </div>
    <div class="modal" id="agenda-modal" hidden>
      <div class="dialog agenda-dialog">
        <div class="agenda-head">
          <h2>Project Task Agenda</h2>
          <span class="agenda-summary" id="agenda-summary"></span>
          <button type="button" data-act="agenda-close" aria-label="Close">×</button>
        </div>
        <div class="agenda-controls">
          <input type="text" id="agenda-filter" placeholder="Filter tasks, files, @assignee, #tag, !1…" autocomplete="off" />
          <select id="agenda-group-sel">
            <option value="urgency">Group: Urgency</option>
            <option value="file">Group: File</option>
            <option value="priority">Group: Priority</option>
            <option value="assignee">Group: Assignee</option>
            <option value="tag">Group: Tag</option>
          </select>
          <select id="agenda-state-sel">
            <option value="open">Open only</option>
            <option value="all">All states</option>
          </select>
        </div>
        <div class="agenda-chips" id="agenda-chips"></div>
        <div class="agenda-body" id="agenda-body"></div>
      </div>
    </div>
    <div class="modal" id="caldav-modal" hidden>
      <form class="dialog caldav-dialog" id="caldav-form">
        <h2>CalDAV / iCalendar Sync</h2>
        <label class="caldav-field"><span>Collection or .ics URL</span><input type="url" name="url" placeholder="https://dav.example.com/calendars/user/tasks/" required /></label>
        <label class="caldav-field"><span>Username</span><input type="text" name="username" autocomplete="username" /></label>
        <label class="caldav-field"><span>Password / App token</span><input type="password" name="password" autocomplete="current-password" /></label>
        <div class="caldav-status" id="caldav-status"></div>
        <div class="dialog-actions">
          <button type="button" data-act="caldav-pull">Pull & Merge</button>
          <button type="button" class="primary" data-act="caldav-push">Push Tasks</button>
          <button type="button" data-act="caldav-close">Close</button>
        </div>
      </form>
    </div>
    <div class="modal" id="crypto-modal" hidden>
      <form class="dialog alert-dialog" id="crypto-form">
        <h2 id="crypto-title">Passphrase</h2>
        <p id="crypto-desc"></p>
        <input type="password" id="crypto-pass" class="crypto-pass-input" placeholder="Enter passphrase…" autocomplete="off" />
        <div class="dialog-actions">
          <button type="button" data-act="crypto-cancel">Cancel</button>
          <button type="submit" class="primary" id="crypto-ok">Unlock</button>
        </div>
      </form>
    </div>
`;
