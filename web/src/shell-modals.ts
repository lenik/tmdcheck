export const EXTRA_MODALS_HTML = `
    <div class="modal" id="alert-modal" hidden>
      <div class="dialog alert-dialog">
        <h2 id="alert-title">tmdcheck</h2>
        <p id="alert-body"></p>
        <div class="dialog-actions">
          <button type="button" id="alert-ok">OK</button>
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
          <button type="button" class="search-tog" id="btn-case-sens" aria-pressed="false" title="Match Case (Alt+C)"><svg viewBox="0 0 16 16" width="14" height="14"><text x="1.5" y="12" font-size="10.5" font-weight="600" fill="currentColor" font-family="sans-serif">Aa</text></svg></button>
          <button type="button" class="search-tog" id="btn-use-regex" aria-pressed="false" title="Regular Expression (Alt+E)"><svg viewBox="0 0 16 16" width="14" height="14"><circle cx="4" cy="11.5" r="1.4" fill="currentColor"/><path d="M10.5 3.5v6M7.9 5l5.2 3M13.1 5l-5.2 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></button>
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
          <button type="submit" class="primary" data-act="search-next" title="Find Next (Alt+F)"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg><span><u>F</u>ind</span></button>
          <button type="button" data-act="search-prev" title="Find Backward (Alt+B)"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5 5.5 8 10 12.5"/></svg><span><u>B</u>ackward</span></button>
          <button type="button" data-act="search-replace" id="btn-search-replace" title="Replace (Alt+R)"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h8l-2-2"/><path d="M13 11H5l2 2"/></svg><span><u>R</u>eplace</span></button>
          <button type="button" data-act="search-replace-all" id="btn-search-replace-all" title="Replace All (Alt+A)"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5h9l-2-2"/><path d="M13.5 9h-9l2 2"/><path d="M4.5 13.5h7"/></svg><span>Replace <u>A</u>ll</span></button>
          <button type="button" data-act="search-close" title="Close (Esc)"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="m4 4 8 8M12 4 4 12"/></svg><span>Close</span></button>
        </div>
      </form>
    </div>
`;
