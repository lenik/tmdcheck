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
    <div class="modal" id="search-modal" hidden>
      <form class="dialog search-dialog" id="search-form">
        <div class="search-head">
          <h2 id="search-title"></h2>
          <span class="search-count" id="search-count">0 / 0</span>
        </div>
        <div class="search-row">
          <input type="text" name="query" placeholder="Find text..." />
          <label class="search-opt"><input type="checkbox" name="case_sens" /> Aa</label>
          <label class="search-opt"><input type="checkbox" name="use_regex" /> .*</label>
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
          <div class="dialog-actions">
            <button type="button" data-act="search-replace">Replace</button>
            <button type="button" data-act="search-replace-all">Replace All</button>
          </div>
        </div>
        <div class="dialog-actions">
          <button type="button" data-act="search-prev">Prev</button>
          <button type="submit" class="primary" data-act="search-next">Next</button>
          <button type="button" data-act="search-close">Close</button>
        </div>
      </form>
    </div>
`;
