// Unified browser UI. All real data flows through authenticated same-origin APIs; provider credentials never belong in this file.
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id),
    main = $("main");
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  let key = "",
    records = [],
    batches = [],
    profiles = [],
    activeProfile = "",
    pendingInputs = [],
    csv = "",
    mapping = {},
    selectedBatch = "",
    current = null,
    poll = null,
    routeToken = 0,
    busy = false,
    updatePreview = null,
    profileRecord = null,
    selectedProvider = "",
    selectedModel = "";
  const fmt = (d) =>
    d
      ? new Date(d).toLocaleString(undefined, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : "—";
  const labels = {
    saved: "Saved prospect",
    strong: "Strong match",
    needs_review: "Needs review",
    poor: "Poor match",
    review: "Needs review",
    draft: "Draft ready",
    approved: "Approved draft",
    rejected: "Rejected",
    pending: "Waiting",
    running: "Running",
    succeeded: "Saved",
    failed: "Failed",
    paused: "Paused",
    cancelled: "Cancelled",
    completed: "Completed",
  };
  const badge = (s) =>
    `<span class="badge ${["succeeded", "approved", "completed", "likely", "saved", "strong"].includes(s) ? "green" : ["failed", "rejected", "poor"].includes(s) ? "red" : ["running", "paused", "uncertain"].includes(s) ? "amber" : ""}">${esc(labels[s] || s)}</span>`;
  function toast(t, error = false) {
    $("toast").textContent = t;
    $("toast").hidden = false;
    $("toast").style.background = error ? "#8a3333" : "#163c3b";
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => ($("toast").hidden = true), 6500);
  }
  async function api(path, body) {
    const r = await fetch("/api/" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", "X-Demo-Key": key },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error([data.error, ...(data.reasons || [])].join(" "));
    return data;
  }
  const profileApi = async (action, args = []) =>
    (await api(action, { args })).value;
  async function work(fn) {
    if (busy) return;
    busy = true;
    main.dataset.busy = "true";
    const buttons = [...main.querySelectorAll("button")];
    const disabled = buttons.map((b) => b.disabled);
    buttons.forEach((b) => (b.disabled = true));
    try {
      await fn();
    } catch (e) {
      toast(e.message, true);
    } finally {
      buttons.forEach((b, i) => (b.disabled = disabled[i]));
      busy = false;
      main.dataset.busy = "false";
      syncResearchButtons();
    }
  }
  function go(path) {
    if (location.hash === "#" + path) render();
    else location.hash = path;
  }
  const head = (title, desc, buttons = "") =>
    `<div class="page-head"><div><p class="eyebrow muted">OUTREACH WORKSPACE</p><h1>${title}</h1><p>${desc}</p></div><div class="actions">${buttons}</div></div>`;
  const empty = (title, text, action = "") =>
    `<div class="empty"><div class="empty-icon">◫</div><h2>${title}</h2><p>${text}</p>${action}</div>`;
  const linkButton = (text, route) =>
    `<button data-go="${esc(route)}" class="primary">${text}</button>`;
  function options(items, value) {
    return items
      .map(
        (p) =>
          `<option value="${esc(p.id)}" ${p.id === value ? "selected" : ""}>${esc(p.name)}</option>`,
      )
      .join("");
  }
  function wire() {
    main
      .querySelectorAll("[data-go]")
      .forEach((b) => (b.onclick = () => go(b.dataset.go)));
  }
  async function refresh() {
    const [r, b, p] = await Promise.all([
      api("research/history"),
      api("research/batches"),
      profileApi("listProfiles"),
    ]);
    records = r.records;
    batches = b.batches;
    profiles = p.profiles;
    activeProfile = p.activeProfileId;
  }
  async function download(path, name) {
    const r = await fetch("/api/research/export" + path, {
      headers: { "X-Demo-Key": key },
    });
    if (!r.ok) throw new Error("Download failed. Try again.");
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function queueTable(list) {
    return list.length
      ? `<div class="table-wrap"><table><thead><tr><th>Company</th><th>Fit score</th><th>Profile</th><th>Status</th><th>Follow-up</th><th></th></tr></thead><tbody>${list.map((r) => `<tr><td><strong>${esc(r.company)}</strong><span class="muted">${esc(r.template)} template · ${esc(r.identity)} match</span></td><td><strong>${r.score}</strong><span class="muted">out of 100</span></td><td>${esc(r.profile)}</td><td>${badge(r.prospect_status === "pending" ? "review" : r.prospect_status)} ${badge(r.stage)}<span class="muted">${esc(r.notes || "")}</span></td><td>${esc(r.follow_up || "—")}</td><td><button class="small" data-go="company/${r.id}">Review</button></td></tr>`).join("")}</tbody></table></div>`
      : empty(
          "Your queue starts here",
          "Successful research is saved here automatically, ready for your review.",
          linkButton("Research companies", "research"),
        );
  }
  function batchTable(list) {
    return list.length
      ? `<div class="table-wrap"><table><thead><tr><th>Batch</th><th>Progress</th><th>Status</th><th></th></tr></thead><tbody>${list.map((b) => `<tr><td><strong>${esc(b.name)}</strong><span class="muted">${fmt(b.created_at)} · ${esc(b.profile.name)}</span></td><td>${b.counts.succeeded || 0} saved / ${b.total}<span class="muted">${b.counts.failed || 0} failed · ${b.counts.pending || 0} waiting</span></td><td>${badge(b.status)}</td><td><button class="small" data-go="batch/${b.id}">View batch</button></td></tr>`).join("")}</tbody></table></div>`
      : empty(
          "No research batches yet",
          "Upload an Apollo list to research multiple companies in one run.",
        );
  }
  function overview() {
    const counts = (s) => records.filter((r) => r.stage === s).length;
    main.innerHTML =
      head(
        "A clearer path to your next conversation.",
        "Research companies, review what matters, and create outreach with context.",
        linkButton("Start research", "research"),
      ) +
      `<div class="stats"><div class="stat"><span>Companies researched</span><strong>${records.length}</strong><small>Saved to your workspace</small></div><div class="stat"><span>Ready for review</span><strong>${records.filter((r) => r.prospect_status === "pending").length}</strong><small>Evidence waiting for your review</small></div><div class="stat"><span>Email drafts</span><strong>${counts("draft") + counts("approved")}</strong><small>Prepared, never automatically sent</small></div><div class="stat"><span>Saved prospects</span><strong>${records.filter((r) => r.prospect_status === "saved").length}</strong><small>Companies to contact in the future</small></div></div><div class="hero"><div><h2>Your list. A more informed approach.</h2><p>Bring your Apollo export. We’ll research the companies, preserve the sources, and organize the results for review.</p></div>${linkButton("Import a company list", "research")}</div><section class="card flush"><div class="card-head"><h2>Recent research</h2><button data-go="research">View all batches</button></div>${batchTable(batches.slice(0, 4))}</section><section class="card flush"><div class="card-head"><h2>Needs your attention</h2><button data-go="queue">Open review queue</button></div>${queueTable(records.filter((r) => r.prospect_status === "pending").slice(0, 5))}</section>`;
    wire();
  }
  function researchPage() {
    main.innerHTML =
      head(
        "Company research",
        "Import an Apollo CSV or add companies manually. One batch can research up to 500 companies.",
      ) +
      `<div class="grid"><section class="card"><h2>Bring your company list</h2><label>Import mode<select id="import-mode"><option value="research">Start new research</option><option value="update">Update existing records · no API credits</option></select></label><p id="import-mode-note" class="muted">Import a list for a new research batch.</p><div class="upload"><h3>Upload your Apollo export</h3><p>CSV · up to 500 rows · 800 KB maximum</p><input id="csv-file" type="file" accept=".csv,text/csv" aria-label="Apollo CSV file"><button id="read-csv">Import CSV</button></div><details id="mapping-wrap" hidden><summary>Adjust column mapping</summary><div id="mapping-fields" class="form-grid"></div><button id="apply-mapping">Apply mapping</button></details><p id="import-note" class="muted"></p></section><section class="card"><h2>Or add a company</h2><label>Company name<input id="add-company" maxlength="200" placeholder="Company name"></label><div class="form-grid"><label>Email · optional<input id="add-email" type="email" placeholder="contact@company.com"></label><label>Website · optional<input id="add-website" placeholder="company.com"></label></div><button id="add-one">Add to this batch</button><p class="muted">An email or website helps distinguish companies with similar names.</p></section></div><section class="card" style="margin-top:22px"><div class="page-head"><div><h2>Prepare your batch</h2><p>Each successful result is saved to the server and added to the review queue.</p></div><button id="clear-inputs">Clear list</button></div><div class="form-grid"><label>Batch name<input id="batch-name" maxlength="100" value="Company research · ${new Date().toLocaleDateString()}"></label><label>Scoring profile<select id="batch-profile">${options(profiles, activeProfile)}</select></label></div><div id="input-list"></div><div id="update-preview" hidden></div><div class="note" id="research-cost-note">Starting a batch uses OpenRouter credits for web search and AI analysis. Duplicate company + website entries are grouped. Existing saved results are kept; starting another batch runs fresh research.</div><div class="sticky-actions"><span id="input-count"></span><button class="primary" id="start-batch">Start research batch</button></div></section><section class="card flush"><div class="card-head"><h2>Batch history</h2></div>${batchTable(batches)}</section>`;
    wire();
    renderInputs();
    $("import-mode").onchange = () => {
      updatePreview = null;
      $("update-preview").hidden = true;
      syncResearchButtons();
      renderInputs();
    };
    $("add-one").onclick = () => {
      const company = $("add-company").value.trim(),
        email = $("add-email").value.trim(),
        website = $("add-website").value.trim();
      if (!company) return toast("Enter a company name.", true);
      if (email && !$("add-email").checkValidity())
        return toast("Enter a valid email or leave it blank.", true);
      pendingInputs.push({ company, email, website });
      $("add-company").value = "";
      $("add-email").value = "";
      $("add-website").value = "";
      renderInputs();
    };
    $("clear-inputs").onclick = () => {
      pendingInputs = [];
      renderInputs();
    };
    const doImport = async () => {
      updatePreview = null;
      $("update-preview").hidden = true;
      const d = await api("research/import", { csv, mapping });
      pendingInputs = d.companies;
      mapping = d.mapping;
      $("mapping-wrap").hidden = false;
      $("mapping-fields").innerHTML = Object.entries(mapping)
        .map(
          ([field, value]) =>
            `<label>${esc(field.replaceAll("_", " "))}<select data-map="${esc(field)}"><option value="">Not provided</option>${d.headers.map((h) => `<option ${h === value ? "selected" : ""} value="${esc(h)}">${esc(h)}</option>`).join("")}</select></label>`,
        )
        .join("");
      $("import-note").textContent =
        `${pendingInputs.length} companies imported. ` + d.errors.join(" ");
      renderInputs();
    };
    $("read-csv").onclick = () =>
      work(async () => {
        const f = $("csv-file").files[0];
        if (!f) throw new Error("Choose a CSV file.");
        if (f.size > 800000) throw new Error("CSV must be under 800 KB.");
        csv = await f.text();
        mapping = {};
        await doImport();
      });
    $("apply-mapping").onclick = () =>
      work(async () => {
        mapping = Object.fromEntries(
          [...main.querySelectorAll("[data-map]")].map((s) => [
            s.dataset.map,
            s.value,
          ]),
        );
        await doImport();
      });
    $("start-batch").onclick = () =>
      work(async () => {
        if ($("import-mode").value === "update") {
          await showUpdatePreview();
          return;
        }
        if (!pendingInputs.length) throw new Error("Add at least one company.");
        if (pendingInputs.length > 500)
          throw new Error("Use at most 500 companies per batch.");
        if (
          !confirm(
            `Start paid research for ${pendingInputs.length} company entries using OpenRouter?`,
          )
        )
          return;
        const b = await api("research/batches", {
          inputs: pendingInputs,
          name: $("batch-name").value,
          profile_id: $("batch-profile").value,
        });
        pendingInputs = [];
        toast("Batch started. You can leave this page while the server works.");
        go("batch/" + b.id);
      });
  }
  function syncResearchButtons() {
    if (!$("start-batch")) return;
    const update = $("import-mode")?.value === "update";
    $("start-batch").disabled =
      busy || !pendingInputs.length || (update && !csv);
    $("start-batch").textContent = update
      ? "Preview existing-record updates"
      : "Start research batch";
    $("add-one").disabled = busy || update;
    $("research-cost-note").textContent = update
      ? "CSV updates use no API credits. Existing scoring profiles are retained; scores recalculate locally. Review the preview before confirming."
      : "Starting a batch uses OpenRouter credits for web search and AI analysis. Duplicate company + website entries are grouped. Existing saved results are kept; starting another batch runs fresh research.";
    $("import-mode-note").textContent = update
      ? "Supplement saved companies from the CSV. No AI calls. All imported CSV rows are previewed; edit the file to remove rows. Unmatched or ambiguous companies are skipped."
      : "Import a list for a new research batch.";
  }
  async function showUpdatePreview() {
    const p = await api("research/updates/preview", { csv, mapping });
    updatePreview = p.token;
    const box = $("update-preview");
    box.hidden = false;
    box.innerHTML =
      "<h3>Review proposed updates</h3><p>" +
      Object.entries(p.counts)
        .map(([k, v]) => esc(k) + ": " + v)
        .join(" · ") +
      "</p><p>No changes have been saved. Existing research, profile, decisions, notes and draft text are retained. Added facts are labeled CSV; conflicting values need review. Existing drafts may need reapproval.</p>" +
      (p.errors.length
        ? '<div class="note warning">' +
          p.errors.map(esc).join("<br>") +
          "</div>"
        : "") +
      '<div class="table-wrap"><table><thead><tr><th>Company</th><th>Result</th><th>Changes / review</th></tr></thead><tbody>' +
      p.rows
        .map(
          (r) =>
            "<tr><td>" +
            esc(r.company) +
            "</td><td>" +
            esc(r.status) +
            "</td><td>" +
            esc(r.message) +
            " " +
            esc((r.added || []).join(", ")) +
            " " +
            esc((r.conflicts || []).join("; ")) +
            (r.incoming
              ? "<details><summary>Incoming values</summary><pre>" +
                esc(JSON.stringify(r.incoming, null, 2)) +
                "</pre></details>"
              : "") +
            (r.record_id
              ? ' <a href="#company/' +
                esc(r.record_id) +
                '">Review saved company</a>'
              : "") +
            (r.candidates || [])
              .map(
                (c) =>
                  ' <a href="#company/' +
                  esc(c.id) +
                  '">Review ' +
                  esc(c.company) +
                  "</a>",
              )
              .join("") +
            "</td></tr>",
        )
        .join("") +
      '</tbody></table></div><button id="confirm-update" class="primary" ' +
      (!p.counts.updated ? "disabled" : "") +
      ">Confirm " +
      p.counts.updated +
      " company updates</button>";
    $("confirm-update").onclick = () =>
      work(async () => {
        if (!updatePreview) throw new Error("Preview again first.");
        const result = await api("research/updates/confirm", {
          token: updatePreview,
        });
        updatePreview = null;
        box.innerHTML =
          '<div class="note">' +
          result.updated +
          " existing companies updated. " +
          result.skipped +
          " unmatched, ambiguous or invalid groups skipped. No API credits used.</div>";
        await refresh();
        toast(
          "Updates saved. Review the companies in your queue or saved prospects.",
        );
      });
  }
  function renderInputs() {
    if (!$("input-list")) return;
    $("input-count").textContent = pendingInputs.length + " companies ready";
    syncResearchButtons();
    $("input-list").innerHTML = pendingInputs.length
      ? `<div class="table-wrap" style="max-height:360px"><table><thead><tr><th>Company</th><th>Email hint</th><th>Website</th><th></th></tr></thead><tbody>${pendingInputs.map((c, i) => `<tr><td>${esc(c.company)}</td><td>${esc(c.email || "—")}</td><td>${esc(c.website || "—")}</td><td><button class="small" ${$("import-mode")?.value === "update" ? "disabled" : ""} data-remove="${i}" aria-label="Remove ${esc(c.company)}">Remove</button></td></tr>`).join("")}</tbody></table></div>`
      : empty("Your list is empty", "Import a CSV or add a company above.");
    main.querySelectorAll("[data-remove]").forEach(
      (b) =>
        (b.onclick = () => {
          pendingInputs.splice(Number(b.dataset.remove), 1);
          renderInputs();
        }),
    );
  }
  async function batchPage(id, token) {
    clearTimeout(poll);
    const b = await api("research/batches/" + id);
    if (token !== routeToken) return;
    selectedBatch = id;
    const counts = b.jobs.reduce(
        (a, j) => ((a[j.status] = (a[j.status] || 0) + 1), a),
        {},
      ),
      done =
        (counts.succeeded || 0) +
        (counts.failed || 0) +
        (counts.cancelled || 0);
    main.innerHTML =
      head(
        esc(b.name),
        `${b.jobs.length} companies · ${esc(b.profile.name)} profile · Started ${fmt(b.created_at)}`,
        `<button data-go="queue">Review saved results</button>`,
      ) +
      `<section class="card"><div class="page-head"><div><h2>${counts.succeeded || 0} saved to the review queue</h2><p>${counts.running || 0} researching · ${counts.pending || 0} waiting · ${counts.failed || 0} failed</p></div>${badge(b.status)}</div><div class="progress"><span style="width:${(100 * done) / b.jobs.length}%"></span></div><div class="actions">${b.status === "running" ? '<button data-control="pause">Pause batch</button>' : ""}${b.status === "paused" ? '<button class="primary" data-control="resume">Resume batch</button>' : ""}${counts.failed && b.status !== "cancelled" ? '<button data-control="retry">Retry failed companies</button>' : ""}${["running", "paused"].includes(b.status) ? '<button class="danger" data-control="cancel">Cancel remaining</button>' : ""}<button data-download="csv">Download CSV</button><button data-download="json">Download complete JSON</button></div><p class="muted">Pause and cancel stop new work. Searches already in progress finish and are saved. Successful results are never repeated when you resume.</p></section><section class="card flush"><div class="table-wrap"><table><thead><tr><th>Company</th><th>Status</th><th>Attempts</th><th>Details</th></tr></thead><tbody>${b.jobs.map((j) => `<tr><td><strong>${esc(j.input.company)}</strong></td><td>${badge(j.status)}</td><td>${j.attempts}</td><td>${j.status === "succeeded" ? `<button class="small" data-go="company/${j.id}">Review company</button>` : esc(j.error || "—")}</td></tr>`).join("")}</tbody></table></div></section>`;
    wire();
    main.querySelectorAll("[data-control]").forEach(
      (btn) =>
        (btn.onclick = () =>
          work(async () => {
            if (
              ["cancel", "retry", "resume"].includes(btn.dataset.control) &&
              !confirm(
                btn.dataset.control === "cancel"
                  ? "Cancel all waiting companies?"
                  : "Continue research? Pending or retried work uses OpenRouter credits.",
              )
            )
              return;
            await api(`research/batches/${id}/${btn.dataset.control}`, {});
            await batchPage(id, token);
          })),
    );
    main
      .querySelectorAll("[data-download]")
      .forEach(
        (btn) =>
          (btn.onclick = () =>
            work(() =>
              download(
                `?batch_id=${id}&format=${btn.dataset.download}`,
                `research-${id}.${btn.dataset.download}`,
              ),
            )),
      );
    if (b.status === "running" || counts.running) {
      poll = setTimeout(() => {
        if (!busy && token === routeToken)
          batchPage(id, token).catch((e) => toast(e.message, true));
        else if (token === routeToken)
          poll = setTimeout(
            () => batchPage(id, token).catch((e) => toast(e.message, true)),
            3000,
          );
      }, 3000);
    }
  }
  function queuePage(view = "queue") {
    const emailView = view === "emails",
      status =
        view === "prospects"
          ? "saved"
          : view === "rejected"
            ? "rejected"
            : "pending";
    const title = {
      queue: "Review queue",
      prospects: "Saved prospects",
      rejected: "Rejected companies",
      emails: "Email drafts",
    }[view];
    const desc = {
      queue:
        "Grouped using each result’s scoring profile. A completed scrape is not an approved prospect.",
      prospects:
        "Companies you chose to contact later. No verified email is required to save a prospect.",
      rejected:
        "Companies you passed on. Open a company to reconsider your decision.",
      emails:
        "Draft approval is separate from company approval. Nothing is sent automatically.",
    }[view];
    main.innerHTML =
      head(
        title,
        desc,
        `<button id="export-csv">Download ${emailView ? "all" : "this list"} CSV</button><button id="export-json">Download ${emailView ? "all" : "this list"} JSON</button>`,
      ) +
      `<div class="toolbar"><input id="queue-search" placeholder="Search companies or notes…" aria-label="Search companies"><select id="queue-stage" aria-label="Filter fit"><option value="">All fit groups</option><option value="strong">Strong matches</option><option value="needs_review">Needs review</option><option value="poor">Poor matches</option></select><span class="muted" id="queue-count"></span></div><div id="queue-table"></div>`;
    const filter = () => {
      const q = $("queue-search").value.toLowerCase(),
        group = $("queue-stage").value;
      const list = records.filter(
        (r) =>
          (emailView
            ? ["draft", "approved"].includes(r.stage) &&
              r.prospect_status !== "rejected"
            : r.prospect_status === status) &&
          (!group || r.classification.group === group) &&
          (r.company + " " + r.notes).toLowerCase().includes(q),
      );
      list.sort((a, b) =>
        view === "prospects"
          ? (a.follow_up || "9999").localeCompare(b.follow_up || "9999") ||
            b.score - a.score
          : b.score - a.score,
      );
      $("queue-count").textContent = list.length + " companies";
      $("queue-table").innerHTML = list.length
        ? view === "queue"
          ? ["strong", "needs_review", "poor"]
              .filter((g) => !group || g === group)
              .map((g) => {
                const items = list.filter((r) => r.classification.group === g);
                return `<section class="card flush"><div class="card-head"><h2>${labels[g]} · ${items.length}</h2></div>${items.length ? queueTable(items) : '<p style="padding:20px" class="muted">No companies in this group.</p>'}</section>`;
              })
              .join("")
          : `<section class="card flush">${queueTable(list)}</section>`
        : empty(
            "No companies in this view",
            view === "prospects"
              ? "Open a company in the review queue and choose Save as prospect."
              : "Your saved results and decisions will appear here.",
          );
      wire();
    };
    $("queue-search").oninput = filter;
    $("queue-stage").onchange = filter;
    filter();
    const query = emailView ? "" : `&prospect_status=${status}`;
    $("export-csv").onclick = () =>
      work(() => download("?format=csv" + query, view + ".csv"));
    $("export-json").onclick = () =>
      work(() => download("?format=json" + query, view + ".json"));
  }
  function manualContactPanel(r) {
    return (
      '<section class="card"><h2>Contacts</h2><p>Manual and CSV contacts are user supplied. All addresses require independent verification.</p>' +
      (r.contacts || [])
        .map(
          (c) =>
            '<div class="fact"><strong>' +
            esc(c.name || "General company / unassigned email") +
            "</strong><p>" +
            esc([c.role, c.email, c.phone].filter(Boolean).join(" · ")) +
            "</p><small>" +
            esc(c.origins.join(", ")) +
            "</small>" +
            (c.notes ? '<p class="muted">' + esc(c.notes) + "</p>" : "") +
            "</div>",
        )
        .join("") +
      '<button id="recover-contacts">Recover emails from saved sources · no credits</button><p class="muted">Checks existing official-company excerpts only. It does not fetch new pages.</p>' +
      '<details id="manual-contact-form"><summary>Add contact manually</summary><input id="manual-contact-id" type="hidden"><label>Full name<input id="manual-name" maxlength="200" required></label><label>Job title<input id="manual-role" maxlength="200" required></label><label>Email address<input id="manual-email" type="email" maxlength="320" required></label><label>Phone · optional<input id="manual-phone" maxlength="100"></label><label>Source or notes · optional<textarea id="manual-notes" maxlength="2000"></textarea></label><button id="save-manual">Save contact</button><button id="reset-manual">Clear form</button></details>' +
      (r.manual_contacts || [])
        .map(
          (c) =>
            "<p>" +
            esc(c.name) +
            ' <button data-edit-contact="' +
            esc(c.id) +
            '">Edit</button> <button data-remove-contact="' +
            esc(c.id) +
            '">Remove</button></p>',
        )
        .join("") +
      "</section>"
    );
  }
  function wireManualContacts(r, id, token) {
    $("reset-manual").onclick = () => {
      for (const k of ["contact-id", "name", "role", "email", "phone", "notes"])
        $("manual-" + k).value = "";
    };
    $("save-manual").onclick = () =>
      work(async () => {
        for (const field of ["name", "role", "email"])
          if (!$("manual-" + field).reportValidity()) return;
        const contact = Object.fromEntries(
          ["name", "role", "email", "phone", "notes"].map((k) => [
            k,
            $("manual-" + k).value,
          ]),
        );
        const contactId = $("manual-contact-id").value;
        await api("research/records/" + id + "/contacts", {
          action: contactId ? "edit" : "add",
          ...(contactId ? { id: contactId } : {}),
          contact,
        });
        toast("Contact saved. No API credits used.");
        await companyPage(id, token);
      });
    main.querySelectorAll("[data-edit-contact]").forEach(
      (b) =>
        (b.onclick = () => {
          const c = r.manual_contacts.find(
            (c) => c.id === b.dataset.editContact,
          );
          $("manual-contact-id").value = c.id;
          for (const k of ["name", "role", "email", "phone", "notes"])
            $("manual-" + k).value = c[k] || "";
          $("manual-contact-form").open = true;
          $("manual-name").focus();
        }),
    );
    main.querySelectorAll("[data-remove-contact]").forEach(
      (b) =>
        (b.onclick = () =>
          work(async () => {
            if (
              !confirm(
                "Remove this manual contact? Research findings and draft text will stay saved.",
              )
            )
              return;
            await api("research/records/" + id + "/contacts", {
              action: "remove",
              id: b.dataset.removeContact,
            });
            toast("Manual contact removed.");
            await companyPage(id, token);
          })),
    );
    $("recover-contacts").onclick = () =>
      work(async () => {
        const result = await api(
          "research/records/" + id + "/recover-contacts",
          {},
        );
        toast(
          result.added +
            " addresses recovered from saved excerpts. No API credits used.",
        );
        await companyPage(id, token);
      });
  }
  function getReview() {
    return {
      contact_name: $("contact-name").value,
      email: $("contact-email").value,
      identity_confirmed: $("confirm-identity").checked,
      email_verified: $("confirm-email").checked,
      no_opt_out: $("confirm-optout").checked,
    };
  }
  function getSender() {
    return {
      name: $("sender-name").value,
      company: $("sender-company").value,
      offer: $("sender-offer").value,
    };
  }
  async function loadModels() {
    const p = $("email-provider").value;
    selectedProvider = p;
    const d = await api("email-demo/models?provider=" + p);
    if (!$("email-model")) return;
    $("email-model").innerHTML = options(
      d.models.map((m) => ({ id: m.id, name: m.name })),
      d.models.some((m) => m.id === selectedModel)
        ? selectedModel
        : d.defaultModel,
    );
    selectedModel = $("email-model").value;
    $("model-note").textContent = d.models.length
      ? "Model usage is charged through the selected provider."
      : "No compatible models are available.";
  }
  async function companyPage(id, token) {
    const r = await api("research/records/" + id);
    if (token !== routeToken) return;
    current = r;
    const w = r.workflow || {},
      rv = w.review || {},
      sender = w.sender || {},
      stage = w.stage || "review",
      prospect =
        w.prospect_status || (stage === "rejected" ? "rejected" : "pending");
    const contacts = r.contacts || [],
      names = [...new Set(contacts.map((c) => c.name).filter(Boolean))],
      emails = [...new Set(contacts.map((c) => c.email).filter(Boolean))];
    main.innerHTML =
      head(
        esc(r.input.company),
        `Saved ${fmt(r.created_at)} · ${esc(r.prepared.profile.name)} profile`,
        `<button data-go="queue">Back to queue</button><button id="download-record">Download result</button>`,
      ) +
      `<section class="card"><div class="page-head"><div><h2>Company decision</h2><p>Save a promising company now; verify its contact and prepare outreach later.</p></div>${badge(prospect === "pending" ? "review" : prospect)}</div><label>Notes / rejection reason<textarea id="prospect-notes" maxlength="5000">${esc(w.prospect_notes || "")}</textarea></label><label>Follow-up date · optional<input id="follow-up" type="date" value="${esc(w.follow_up || "")}"></label><div class="actions"><button class="primary" data-prospect="saved">${prospect === "saved" ? "Update saved prospect" : "Save as prospect"}</button><button data-prospect="pending">${prospect === "pending" ? "Leave for later" : "Return to review"}</button><button class="danger" data-prospect="rejected">Reject company</button></div><p class="muted">These actions save your notes and date. Saving a prospect does not approve or send an email.</p></section><div class="detail-grid"><div><section class="card"><div class="page-head"><div><p class="section-label" style="margin:0 0 8px">Provisional company fit</p><span class="score-number">${r.prepared.fit_score.total}<small> / 100</small></span></div><div>${badge(stage)} ${badge(r.identity)}</div></div><p>${esc(r.identity_notes)}</p><div class="note">${esc(r.prepared.fit_notes.join(" "))}</div><details><summary>Scoring and template details</summary><p>${esc(r.prepared.fit_score.formula)}</p><p>Initial template: ${esc(r.prepared.template.name)} · ${r.prepared.selection.score}/12 information categories. Contact selection can change the template.</p></details></section><section class="card"><h2>Research findings</h2>${r.facts.length ? r.facts.map((f) => `<div class="fact"><small>${esc(f.field.replaceAll("_", " "))}${f.person ? " · " + esc(f.person) : ""}</small><p>${esc(f.value)}</p><details><summary>Supporting evidence · ${esc(f.source)}</summary><blockquote>${esc(f.quote)}</blockquote></details></div>`).join("") : empty("No supported facts extracted", "Review the sources or research again with a website hint.")}${(r.supplemental_facts || []).length ? "<h3>Supplemental information</h3>" + r.supplemental_facts.map((f) => '<div class="fact"><small>' + esc(f.field) + " · " + esc(f.origin || "supplement") + "</small><p>" + esc(f.value) + "</p><details><summary>Evidence</summary><blockquote>" + esc(f.quote) + "</blockquote></details></div>").join("") : ""}<details><summary>Sources (${r.sources.length})</summary><div class="sources">${r.sources.map((s) => `<p><strong>${esc(s.id)}</strong> · ${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || s.url)}</a>` : esc(s.title)}</p>`).join("")}</div></details>${r.warnings.length ? `<div class="note warning">${r.warnings.map(esc).join("<br>")}</div>` : ""}</section></div><div>${manualContactPanel(r)}<section class="card"><h2>Review this company</h2><p class="muted">Confirm the match and contact before preparing outreach.</p><label>Contact name<select id="contact-name"><option value="">General company greeting</option>${names.map((n) => `<option value="${esc(n)}" ${n === rv.contact_name ? "selected" : ""}>${esc(n)}${contacts.some((c) => c.name === n && c.origins?.includes("manual")) ? " · manual" : ""}</option>`).join("")}</select></label><label>Contact email<select id="contact-email"><option value="">Select an email</option>${emails
        .map(
          (e) =>
            `<option value="${esc(e)}" ${e === rv.email ? "selected" : ""}>${esc(e)} · ${esc(
              contacts
                .filter((c) => c.email === e)
                .map(
                  (c) =>
                    (c.kind === "general"
                      ? "company / unassigned"
                      : "individual") +
                    "; " +
                    c.origins.join(", "),
                )
                .join(" / "),
            )}</option>`,
        )
        .join(
          "",
        )}</select></label><label class="check"><input id="confirm-identity" type="checkbox" ${rv.identity_confirmed ? "checked" : ""}>I reviewed the sources and confirmed the company match.</label><label class="check"><input id="confirm-email" type="checkbox" ${rv.email_verified ? "checked" : ""}>I independently verified the selected email.</label><label class="check"><input id="confirm-optout" type="checkbox" ${rv.no_opt_out ? "checked" : ""}>I checked suppression records and confirmed no email opt-out.</label><div class="actions"><button id="save-review">Save review</button>${stage === "approved" ? '<button id="reopen">Reopen email draft</button>' : ""}</div><div id="review-note" class="muted"></div></section><section class="card"><h2>Prepare an email</h2><label>Your name<input id="sender-name" maxlength="200" value="${esc(sender.name || "")}"></label><label>Your company<input id="sender-company" maxlength="200" value="${esc(sender.company || "")}"></label><label>Approved offer description<textarea id="sender-offer" maxlength="2000">${esc(sender.offer || "")}</textarea></label><div class="form-grid"><label>Provider<select id="email-provider"></select></label><label>Model<select id="email-model"></select></label></div><p id="model-note" class="muted"></p><div class="actions"><button class="primary" id="generate">Generate email draft</button><button id="preview-brief">View AI brief</button></div><details id="brief-details" hidden><summary>Template, data and instructions</summary><pre id="brief-text"></pre></details><p class="muted">Generation saves the draft automatically. Nothing is sent.</p></section></div></div><section class="card"><div class="page-head"><div><h2>Email draft</h2>${w.draft_requires_review ? '<div class="note warning">Company or contact information changed. Review the preserved draft, save edits, and reapprove it.</div>' : ""}<p>Make your edits, save them, then approve the draft when ready.</p></div>${badge(stage)}</div><label>Subject<input id="draft-subject" maxlength="500" value="${esc(w.draft?.subject || "")}"></label><label>Email body<textarea id="draft-body" rows="12" maxlength="30000">${esc(w.draft?.body || "")}</textarea></label>${w.draft_notes?.length ? `<div class="note warning">${w.draft_notes.map(esc).join("<br>")}</div>` : ""}<div class="actions"><button id="save-draft">Save edits</button><button id="copy-draft">Copy email</button><button id="approve" class="primary">Approve draft</button></div><p class="muted">Approved drafts stay here for export or manual sending. No sending service is connected.</p></section>`;
    wire();
    wireManualContacts(r, id, token);
    $("contact-name").onchange = () => {
      const c = contacts.find(
        (c) => c.name === $("contact-name").value && c.email,
      );
      if (c) $("contact-email").value = c.email;
      $("confirm-email").checked = false;
      $("confirm-optout").checked = false;
    };
    $("contact-email").onchange = () => {
      $("confirm-email").checked = false;
      $("confirm-optout").checked = false;
      const linked = contacts.filter(
        (c) => c.email === $("contact-email").value,
      );
      if (linked.length === 1) $("contact-name").value = linked[0].name;
    };
    main.querySelectorAll("[data-prospect]").forEach(
      (btn) =>
        (btn.onclick = () =>
          work(async () => {
            await api(`research/records/${id}/prospect`, {
              status: btn.dataset.prospect,
              notes: $("prospect-notes").value,
              follow_up: $("follow-up").value,
            });
            toast("Company decision saved.");
            await companyPage(id, token);
          })),
    );
    $("download-record").onclick = () =>
      work(() => download("?id=" + id, "research-" + id + ".json"));
    const payload = () => ({
      research_id: id,
      provider: $("email-provider").value,
      model: $("email-model").value,
      sender: getSender(),
      review: getReview(),
    });
    $("save-review").onclick = () =>
      work(async () => {
        const d = await api(`research/records/${id}/review`, {
          review: getReview(),
          sender: getSender(),
        });
        current = d.record;
        if (!current.workflow?.draft) {
          $("draft-subject").value = "";
          $("draft-body").value = "";
        }
        $("review-note").textContent = d.brief.email_status.eligible_for_email
          ? "Review saved. Ready to draft."
          : d.brief.email_status.reasons.join(" ");
        toast("Review saved.");
      });
    if ($("reject"))
      $("reject").onclick = () =>
        work(async () => {
          await api(`research/records/${id}/stage`, { stage: "rejected" });
          toast("Company rejected.");
          await companyPage(id, token);
        });
    if ($("reopen"))
      $("reopen").onclick = () =>
        work(async () => {
          await api(`research/records/${id}/stage`, { stage: "review" });
          await companyPage(id, token);
        });
    $("preview-brief").onclick = () =>
      work(async () => {
        const b = await api("email-demo/brief", payload());
        $("brief-text").textContent = JSON.stringify(b, null, 2);
        $("brief-details").hidden = false;
        $("brief-details").open = true;
      });
    $("generate").disabled = stage === "approved" || prospect === "rejected";
    $("generate").onclick = () =>
      work(async () => {
        if (!$("email-model").value)
          throw new Error("Choose an available model.");
        const p = payload();
        toast("Generating and saving your draft…");
        const d = await api("email-demo/generate", p);
        toast(`Draft saved · ${d.elapsed_seconds}s`);
        await companyPage(id, token);
      });
    const draft = () => ({
      subject: $("draft-subject").value,
      body: $("draft-body").value,
    });
    $("save-draft").onclick = () =>
      work(async () => {
        await api(`research/records/${id}/draft`, draft());
        toast("Draft changes saved.");
      });
    $("approve").onclick = () =>
      work(async () => {
        await api(`research/records/${id}/draft`, draft());
        await api(`research/records/${id}/stage`, { stage: "approved" });
        toast("Draft approved. No email was sent.");
        await companyPage(id, token);
      });
    $("copy-draft").onclick = () =>
      work(async () => {
        await navigator.clipboard.writeText(
          "Subject: " +
            $("draft-subject").value +
            "\n\n" +
            $("draft-body").value,
        );
        toast("Email copied.");
      });
    $("email-provider").onchange = () => work(loadModels);
    $("email-model").onchange = () => (selectedModel = $("email-model").value);
    try {
      const c = await api("email-demo/cases");
      if (token !== routeToken) return;
      $("email-provider").innerHTML = options(
        c.providers.map((p) => ({
          id: p,
          name: p === "openrouter" ? "OpenRouter" : "OpenAI",
        })),
        c.providers.includes(selectedProvider)
          ? selectedProvider
          : c.defaultProvider,
      );
      if (c.providers.length) await loadModels();
      else
        $("model-note").textContent =
          "Add OPENROUTER_API_KEY in Render to generate emails.";
    } catch (e) {
      if ($("model-note")) $("model-note").textContent = e.message;
    }
  }
  const numeric = (path, label, value) =>
    `<label>${label}<input type="number" min="0" step="any" data-rule="${path}" value="${value}"></label>`;
  async function profilePage(id = activeProfile, token = routeToken) {
    const p = await profileApi("getProfile", [id]);
    if (token !== routeToken) return;
    profileRecord = p;
    const r = p.rules;
    main.innerHTML =
      head(
        "Scoring profiles",
        "Define what makes a company relevant. Each batch keeps a snapshot of the profile it started with.",
      ) +
      `<section class="card"><div class="form-grid"><label>Selected profile<select id="profile-select">${options(profiles, id)}</select></label><div><p class="section-label">Workspace default</p><strong>${esc(profiles.find((p) => p.id === activeProfile)?.name || "Default")}</strong></div></div><div class="actions"><button id="activate-profile">Use as default</button><button id="rename-profile">Rename</button><button class="danger" id="delete-profile">Delete profile</button></div></section><section class="card"><h2>Score weights</h2><p class="muted">Weights must total 100. Public business news alone does not count as buying intent.</p><div class="form-grid">${Object.entries(
        r.weights,
      )
        .map(([k, v]) =>
          numeric(
            "weights." + k,
            k[0].toUpperCase() + k.slice(1) + " weight",
            v,
          ),
        )
        .join(
          "",
        )}</div></section><section class="card"><h2>Industry fit</h2><div class="form-grid">${["tier1", "tier2", "excluded"].map((k) => `<label>${{ tier1: "Tier 1 industries", tier2: "Tier 2 industries", excluded: "Excluded industries" }[k]}<textarea data-list="industry.${k}" placeholder="One industry per line">${esc(r.industry[k].join("\n"))}</textarea></label>`).join("")}${["tier1Score", "tier2Score", "otherScore"].map((k) => numeric("industry." + k, k.replace("Score", " score"), r.industry[k])).join("")}</div></section><section class="card"><h2>Company size</h2><div class="grid">${[
        "employees",
        "revenue",
      ]
        .map(
          (k) =>
            `<div><h3>${k === "employees" ? "Employees" : "Revenue (USD millions)"}</h3><div class="form-grid">${Object.entries(
              r.size[k],
            )
              .map(([name, v]) =>
                numeric(
                  "size." + k + "." + name,
                  {
                    fullMin: "Full-score minimum",
                    fullMax: "Full-score maximum",
                    partialMin: "Partial-score minimum",
                    partialMax: "Partial-score maximum",
                  }[name],
                  v,
                ),
              )
              .join("")}</div></div>`,
        )
        .join(
          "",
        )}</div><div class="form-grid">${["fullScore", "partialScore", "lowScore"].map((k) => numeric("size." + k, k.replace("Score", " score"), r.size[k])).join("")}</div></section><section class="card"><h2>Thresholds and signal settings</h2><div class="form-grid">${Object.entries(
        r.thresholds,
      )
        .map(([k, v]) =>
          numeric(
            "thresholds." + k,
            {
              queueMin: "Queue score threshold",
              strongMin: "Strong-fit threshold",
              cooldownDays: "Contact cooldown (days)",
            }[k],
            v,
          ),
        )
        .join(
          "",
        )}${numeric("interest.halfAfterDays", "Signal half-life (days)", r.interest.halfAfterDays)}${numeric("interest.extraSignalBonus", "Additional signal bonus", r.interest.extraSignalBonus)}</div><p class="muted">The review queue groups companies using these thresholds: strong at or above the strong-fit threshold, poor below the queue threshold, otherwise needs review. Uncertain identities need review; excluded industries are poor matches. Your saved-prospect decisions stay separate.</p></section><div class="sticky-actions"><span>${id === activeProfile ? "Editing the default profile" : "Activate this profile to update it, or save a new copy."}</span><div class="actions"><button id="copy-profile">Save as new profile</button><button id="save-profile" class="primary" ${id !== activeProfile ? "disabled" : ""}>Save changes</button><button id="rescore-records">Re-score open reviews</button></div></div>`;
    const rules = () => {
      const v = structuredClone(p.rules);
      const set = (path, value) => {
        const parts = path.split(".");
        let target = v;
        while (parts.length > 1) target = target[parts.shift()];
        target[parts[0]] = value;
      };
      main
        .querySelectorAll("[data-rule]")
        .forEach((el) =>
          set(el.dataset.rule, el.value === "" ? NaN : Number(el.value)),
        );
      main.querySelectorAll("[data-list]").forEach((el) =>
        set(
          el.dataset.list,
          el.value
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      );
      return v;
    };
    $("profile-select").onchange = () =>
      work(() => profilePage($("profile-select").value, token));
    $("activate-profile").onclick = () =>
      work(async () => {
        await profileApi("activateProfile", [id]);
        await refresh();
        toast(
          "Default profile updated. Existing batches keep their snapshots.",
        );
        await profilePage(id, token);
      });
    $("rename-profile").onclick = () =>
      work(async () => {
        const name = prompt("Profile name", p.name);
        if (!name?.trim()) return;
        await profileApi("renameProfile", [id, name.trim()]);
        await refresh();
        await profilePage(id, token);
      });
    $("delete-profile").onclick = () =>
      work(async () => {
        if (
          !confirm(
            "Delete this saved profile? Existing research snapshots will remain.",
          )
        )
          return;
        await profileApi("deleteProfile", [id]);
        await refresh();
        await profilePage(activeProfile, token);
      });
    $("save-profile").onclick = () =>
      work(async () => {
        await profileApi("saveRules", [rules(), id]);
        toast("Profile saved. Future batches will use these rules.");
      });
    $("copy-profile").onclick = () =>
      work(async () => {
        const name = prompt("New profile name");
        if (!name?.trim()) return;
        const created = await profileApi("createProfile", [
          name.trim(),
          rules(),
        ]);
        await refresh();
        await profilePage(created.id, token);
        toast("New profile saved.");
      });
    $("rescore-records").onclick = () =>
      work(async () => {
        if (
          !confirm(
            "Re-score all open review records using the saved version of this profile? Approved and rejected records will stay unchanged.",
          )
        )
          return;
        const d = await api("research/rescore", { profile_id: id });
        toast(d.count + " records re-scored.");
      });
  }
  async function render() {
    if (!key) return;
    clearTimeout(poll);
    const token = ++routeToken,
      path = location.hash.slice(1) || "overview",
      section = path.split("/")[0];
    $("breadcrumb").textContent =
      {
        overview: "Workspace overview",
        research: "Company research",
        batch: "Research batch",
        queue: "Review queue",
        prospects: "Saved prospects",
        rejected: "Rejected companies",
        company: "Company review",
        emails: "Email drafts",
        profiles: "Scoring profiles",
      }[section] || "Workspace";
    document
      .querySelectorAll("[data-nav]")
      .forEach((a) =>
        a.classList.toggle(
          "active",
          a.dataset.nav ===
            (section === "company"
              ? "queue"
              : section === "batch"
                ? "research"
                : section),
        ),
      );
    main.innerHTML = '<div class="loading">Loading your workspace…</div>';
    try {
      await refresh();
      if (token !== routeToken) return;
      if (section === "overview") overview();
      else if (section === "research") researchPage();
      else if (section === "batch") await batchPage(path.split("/")[1], token);
      else if (section === "company")
        await companyPage(path.split("/")[1], token);
      else if (["queue", "emails", "prospects", "rejected"].includes(section))
        queuePage(section);
      else if (section === "profiles") await profilePage(activeProfile, token);
      else go("overview");
    } catch (e) {
      if (token === routeToken)
        main.innerHTML = empty(
          "Could not load this view",
          esc(e.message),
          '<button data-go="overview">Return to overview</button>',
        );
      wire();
    }
  }
  $("login-form").onsubmit = async (e) => {
    e.preventDefault();
    key = $("password").value;
    $("login-error").textContent = "";
    try {
      await api("research/history");
      $("login").hidden = true;
      $("workspace").hidden = false;
      $("password").value = "";
      await render();
    } catch (e) {
      key = "";
      $("login-error").textContent = e.message;
    }
  };
  $("logout").onclick = () => {
    key = "";
    clearTimeout(poll);
    routeToken++;
    records = [];
    batches = [];
    current = null;
    pendingInputs = [];
    main.textContent = "";
    $("workspace").hidden = true;
    $("login").hidden = false;
  };
  window.addEventListener("hashchange", render);
})();
