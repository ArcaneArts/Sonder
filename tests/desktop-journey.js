(async () => {
  window.addEventListener("unhandledrejection", (e) => console.error(e.reason));
  // Uncaught errors show up in the runner's output next to the step that caused them.
  window.addEventListener("error", (e) =>
    window.__TAURI_INTERNALS__.invoke("plugin:event|emit", {
      event: "journey-progress",
      payload: "Uncaught " + e.message,
    }),
  );
  const emit = (message) =>
    window.__TAURI_INTERNALS__.invoke("plugin:event|emit", {
      event: "journey-result",
      payload: message,
    });
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function wait(fn, label) {
    for (let i = 0; i < 35; i++) {
      const result = fn();
      if (result) return result;
      await delay(80);
    }
    throw Error(label + " | " + document.body.innerText.slice(-2200));
  }
  const visible = (e) => e.getClientRects().length > 0;
  const button = (s, root = document) =>
    wait(
      () =>
        Array.from(root.querySelectorAll("button")).find(
          (e) =>
            visible(e) &&
            (e.getAttribute("aria-label") === s || e.textContent.trim() === s),
        ),
      s,
    );
  async function click(s, root) {
    await window.__TAURI_INTERNALS__.invoke("plugin:event|emit", {
      event: "journey-progress",
      payload: s,
    });
    (await button(s, root)).click();
    await delay(100);
  }
  async function input(selector, value) {
    const e = await wait(() => document.querySelector(selector), selector);
    const proto =
      e.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(e, value);
    e.dispatchEvent(new Event("input", { bubbles: true }));
    return e;
  }
  // Saves a screenshot when the runner sets SONDER_SHOTS; otherwise does nothing.
  async function shot(name, theme) {
    if (!window.journeyShots) return;
    // Shots render offscreen, where CSS transitions and animations don't advance; show end states.
    if (!document.getElementById("shot-still")) {
      const still = document.createElement("style");
      still.id = "shot-still";
      still.textContent =
        "*,*::before,*::after{transition:none!important;animation:none!important}";
      document.head.append(still);
    }
    if (theme) document.documentElement.dataset.theme = theme;
    await delay(700);
    const done = new Promise((resolve) => (window.journeyShotDone = resolve));
    await window.__TAURI_INTERNALS__.invoke("plugin:event|emit", {
      event: "journey-shot",
      payload: name + "-" + innerWidth,
    });
    await done;
  }
  const sheet = () => document.querySelector("[role=dialog]");
  async function name(s, v, action) {
    await click(s);
    await input("[role=dialog] input", v);
    await click(action, sheet());
    await wait(() => !sheet(), "dialog close");
  }
  const editor = () => document.querySelector(".tiptap");
  const text = "The shore remembers.";
  try {
    // Goals live in this device's storage; each run starts without them unless a phase sets them.
    if (!window.journeyPhase.startsWith("goals")) {
      localStorage.removeItem("goals");
      localStorage.removeItem("goal-celebrated");
    }
    if (!window.journeyPhase.startsWith("sprint"))
      localStorage.removeItem("sprint");
    if (!window.journeyPhase.startsWith("export"))
      localStorage.removeItem("author");
    if (!window.journeyPhase.startsWith("focus")) {
      localStorage.removeItem("focus");
      localStorage.removeItem("focus.dim");
      localStorage.removeItem("focus.typewriter");
    }
    if (
      ["set-preferences", "restore-preferences"].includes(window.journeyPhase)
    ) {
      await click("A");
      await wait(editor, "project opened directly in chapter");
      if (innerWidth < 640) {
        await click("Files");
        await click("Chapter.md");
      } else {
        await button("Chapter.md", document.querySelector(".sidebar"));
      }
      await wait(editor, "open manuscript");
      const inset =
        editor().getBoundingClientRect().left -
        document.querySelector(".content").getBoundingClientRect().left;
      if (inset < 16 || inset > 42)
        throw Error("Unexpected manuscript gutter " + inset);
      await click("Settings");
      const restore = window.journeyPhase === "restore-preferences";
      for (const [label, value] of Object.entries({
        Theme: "dark",
        Font: "Monospace",
        "Font size": "24",
        "Line spacing": "Relaxed",
        "Text width": "Full",
      })) {
        const control = await wait(
          () =>
            Array.from(document.querySelectorAll(".preference"))
              .find((row) => row.querySelector("span").textContent === label)
              ?.querySelector("select"),
          label,
        );
        if (restore && control.value !== value)
          throw Error(label + " did not persist");
        control.value = value;
        control.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await click("Write");
      await wait(
        () =>
          editor() &&
          getComputedStyle(editor()).fontFamily.includes("monospace") &&
          getComputedStyle(editor()).fontSize === "24px" &&
          Math.abs(parseFloat(getComputedStyle(editor()).lineHeight) - 45.6) <
            0.1,
        "manuscript typography",
      );
      await emit("passed");
      return;
    }
    if (window.journeyPhase === "material") {
      await wait(
        () => document.querySelector(".workspace-bar"),
        "workspace bar",
      );
      const surface = document.querySelector(".content"),
        body = document.querySelector(".scroll-body"),
        bar = document.querySelector(".workspace-bar"),
        tabs = document.querySelector(".mobile-nav");
      const pattern = document.createElement("div");
      pattern.style.cssText =
        "height:2600px;background:repeating-linear-gradient(90deg,transparent 0px 2px,#fffc 2px 4px),repeating-linear-gradient(90deg,#154782 0px 55px,#b55223 55px 110px)";
      // Background WKWebViews can defer delivery of programmatic scroll events.
      // Use the actual scroll offset and send the same event as a wheel/drag.
      const scroll = (element, position) => {
        element.scrollTop = position;
        element.dispatchEvent(new Event("scroll"));
      };
      body.append(pattern);
      scroll(surface, 1000);
      await wait(
        () =>
          surface.dataset.top === "true" && surface.dataset.bottom === "true",
        "both scroll edges",
      );
      if (
        getComputedStyle(bar.querySelector(".scroll-material")).display ===
          "none" ||
        getComputedStyle(tabs.querySelector(".scroll-material")).display ===
          "none"
      )
        throw Error("Missing bar material");
      const checkpoint = (label) =>
        window.__TAURI_INTERNALS__.invoke("plugin:event|emit", {
          event: "journey-progress",
          payload: label,
        });
      await checkpoint("material-dark");
      await delay(800);
      document.documentElement.dataset.theme = "light";
      await checkpoint("material-light");
      await delay(800);
      scroll(surface, 0);
      await wait(() => surface.dataset.top === "false", "top at rest");
      scroll(surface, surface.scrollHeight);
      await wait(() => surface.dataset.bottom === "false", "bottom at rest");
      pattern.remove();
      await click("Projects");
      await click("New project");
      const panel = sheet();
      await wait(
        () => panel.dataset.top === "false" && panel.dataset.bottom === "false",
        "short sheet",
      );
      panel
        .querySelector("form")
        .insertBefore(pattern, panel.querySelector("footer"));
      await wait(
        () => panel.dataset.top === "false" && panel.dataset.bottom === "true",
        "long sheet at start",
      );
      scroll(panel, 500);
      await wait(
        () => panel.dataset.top === "true" && panel.dataset.bottom === "true",
        "scrolling both sheet edges",
      );
      await checkpoint("sheet-light");
      await delay(800);
      document.documentElement.dataset.theme = "dark";
      await checkpoint("sheet-dark");
      await delay(800);
      scroll(panel, panel.scrollHeight);
      await wait(
        () => panel.dataset.bottom === "false" && panel.dataset.top === "true",
        "long sheet at end",
      );
      await click("Cancel", panel);
      await emit("passed");
      return;
    }
    if (window.journeyPhase === "reopen") {
      await click(localStorage.getItem("journey-project"));
      await button("Tides.md", document.querySelector(".sidebar"));
      await click("Tides.md");
      await wait(() => editor()?.textContent.includes(text), "reopened prose");
      await click("Passage notes");
      await wait(
        () => document.body.innerText.includes("Keep the opening"),
        "reopened note",
      );
      if (sheet()) await click("Close", sheet());
      await click("Stats");
      await wait(
        () =>
          document.querySelector(".stats > .metrics strong")?.textContent !==
            "0" && document.querySelector(".stats > .metrics strong"),
        "reopened activity",
      );
      await click("Write");
      await click("Rename chapter");
      const field = sheet().querySelector("input");
      if (
        field.value !== "Tides" ||
        field.selectionStart !== 0 ||
        field.selectionEnd !== 5
      )
        throw Error("Chapter title selection");
      await input("[role=dialog] input", "Shore");
      await click("Rename", sheet());
      await wait(
        () => document.querySelector("h1")?.textContent === "Shore",
        "renamed heading",
      );
      await click("Actions for Shore.md");
      await click("Move");
      const destination = sheet().querySelector("select");
      destination.value = "";
      destination.dispatchEvent(new Event("change", { bubbles: true }));
      await click("Move", sheet());
      await wait(() => !sheet(), "move complete");
      await click("Compare edits");
      const oldest = await wait(
        () => sheet()?.querySelector("select"),
        "portable revisions",
      );
      oldest.selectedIndex = oldest.options.length - 1;
      oldest.dispatchEvent(new Event("change", { bubbles: true }));
      await wait(
        () =>
          sheet()?.querySelector(".revision-text ins")?.textContent ===
          "**" + text + "**",
        "history after project copy, rename and move",
      );
      await click("Close", sheet());
      await click("Search");
      await input("input[type=search]", "motif");
      await wait(
        () =>
          document
            .querySelector(".results button")
            ?.textContent.includes("Shore.md"),
        "renamed and moved note",
      );
      document.querySelector(".results button").click();
      await wait(
        () => document.querySelector(".notes"),
        "open matching annotation",
      );
      if (sheet()) await click("Close", sheet());
      await click("Projects");
      await name("New project", "Second project", "Create project");
      await click("Chapter 1.md");
      await wait(
        () => editor() && editor().textContent === "",
        "second chapter",
      );
      editor().focus();
      document.execCommand("insertText", false, "The shore");
      await click("Search");
      await input("input[type=search]", "shore");
      await wait(
        () =>
          new Set(
            [...document.querySelectorAll(".results small")].map(
              (e) => e.textContent.split(" / ")[0],
            ),
          ).size === 2,
        "two project results",
      );
      const scope = document.querySelector('[aria-label="Search scope"]');
      scope.selectedIndex = 1;
      scope.dispatchEvent(new Event("change", { bubbles: true }));
      await wait(
        () => document.querySelectorAll(".results button").length === 1,
        "current project results",
      );
      await click("Projects");
      await click("Second project");
      await click("Actions for Chapter 1.md");
      await click("Delete");
      await click("Delete", sheet());
      await wait(() => !sheet(), "recoverable deletion");
      await click("Search");
      await input("input[type=search]", "shore");
      await wait(
        () =>
          document.querySelector(".results button") &&
          !document
            .querySelector(".results")
            .textContent.includes("Second project"),
        "deleted chapter absent",
      );
      document.querySelector(".results button").click();
      await wait(
        () => editor()?.textContent.includes(text),
        "search remaining chapter",
      );
      if (sheet()) await click("Close", sheet());
      const projectRoot =
        window.journeyLibrary + "/" + localStorage.getItem("journey-project");
      await window.__TAURI_INTERNALS__.invoke(
        "plugin:fs|write_text_file",
        new TextEncoder().encode("Edited in another app"),
        { headers: { path: encodeURIComponent(projectRoot + "/Shore.md") } },
      );
      await click("Markdown source");
      await input("textarea.source", "A local revision");
      await click("Stats");
      await wait(
        () =>
          document
            .querySelector("[role=alert]")
            ?.textContent.includes("changed outside"),
        "conflict recovery",
      );
      localStorage.removeItem("journey-project");
      sessionStorage.removeItem("journey-reload");
      await emit("passed");
      return;
    }
    if (window.journeyPhase === "diff") {
      await click("A");
      await click("Markdown source");
      await input("textarea.source", "A quiet sea.");
      await click("Compare edits");
      await wait(
        () => sheet()?.querySelector(".revision-text ins"),
        "first saved change",
      );
      await click("Close", sheet());
      await input("textarea.source", "A restless sea.");
      await click("Compare edits");
      const change = (selector) =>
        sheet()?.querySelector(".revision-text " + selector)?.textContent;
      await wait(
        () => change("del") === "quiet" && change("ins") === "restless",
        "word replacement",
      );
      const [from, to] = sheet().querySelectorAll("select");
      from.selectedIndex = from.options.length - 1;
      from.dispatchEvent(new Event("change", { bubbles: true }));
      to.value = from.options[1].value;
      to.dispatchEvent(new Event("change", { bubbles: true }));
      await wait(
        () =>
          sheet()
            ?.querySelector(".revision-text")
            ?.textContent.includes("quiet") &&
          !sheet()
            ?.querySelector(".revision-text")
            ?.textContent.includes("restless"),
        "two historical saves",
      );
      await click("Close", sheet());
      if (document.querySelector("textarea.source").value !== "A restless sea.")
        throw Error("Comparison changed draft");
      await emit("passed");
      return;
    }
    const outlineTitles = () =>
      [...document.querySelectorAll(".outline-title")].map((e) =>
        e.textContent.trim(),
      );
    const rowFor = (label) =>
      [...document.querySelectorAll(".sidebar [data-reorder-id]")].find(
        (row) => row.querySelector("button span")?.textContent === label,
      );
    if (window.journeyPhase === "outline") {
      await click("Book");
      await wait(
        () => document.querySelector("h1")?.textContent === "Alpha",
        "first chapter in default reading order",
      );
      const names = () =>
        [...document.querySelectorAll(".sidebar .file-row button span")].map(
          (e) => e.textContent,
        );
      await wait(
        () =>
          names().join() ===
          "Outline,Story bible,Export,Part One,Alpha.md,Beta.md,Gamma.md",
        "default sidebar order",
      );
      // Drag Beta above Alpha with the mouse.
      const beta = rowFor("Beta.md"),
        alpha = rowFor("Alpha.md");
      const at = (e, y) => {
        const r = e.getBoundingClientRect();
        return { x: r.left + 40, y: y ?? r.top + r.height / 2 };
      };
      const pointer = (type, { x, y }, target = window) =>
        target.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            clientX: x,
            clientY: y,
            button: 0,
            pointerType: "mouse",
            isPrimary: true,
          }),
        );
      pointer("pointerdown", at(beta), beta);
      pointer("pointermove", at(beta, at(beta).y - 10));
      pointer("pointermove", at(alpha, alpha.getBoundingClientRect().top + 3));
      await wait(() => alpha.dataset.drop === "before", "drop indicator");
      pointer("pointerup", at(alpha, alpha.getBoundingClientRect().top + 3));
      await wait(
        () =>
          names().join() ===
          "Outline,Story bible,Export,Part One,Beta.md,Alpha.md,Gamma.md",
        "dragged order",
      );
      // Move Gamma above Part One from the keyboard.
      const gamma = rowFor("Gamma.md").querySelector("button");
      gamma.focus();
      gamma.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowUp",
          altKey: true,
          bubbles: true,
        }),
      );
      await wait(
        () =>
          names().join() ===
          "Outline,Story bible,Export,Gamma.md,Part One,Beta.md,Alpha.md",
        "keyboard order",
      );
      await click("Outline", document.querySelector(".sidebar"));
      await wait(
        () => outlineTitles().join() === "Gamma,Beta,Alpha",
        "outline in reading order",
      );
      await wait(
        () =>
          document.querySelector(".book-progress p")?.textContent ===
          "0 of 3 chapters done · 6 words",
        "book progress",
      );
      const status = document.querySelector('[aria-label="Status of Gamma"]');
      status.value = "Done";
      status.dispatchEvent(new Event("change", { bubbles: true }));
      await wait(
        () =>
          document
            .querySelector(".book-progress p")
            ?.textContent.startsWith("1 of 3"),
        "status counts toward progress",
      );
      await click("Edit details for Beta");
      await input("[role=dialog] input", "The lighthouse goes dark");
      const pov = sheet().querySelectorAll("input")[1];
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(pov, "Mara");
      pov.dispatchEvent(new Event("input", { bubbles: true }));
      await click("Save", sheet());
      await wait(
        () =>
          !sheet() &&
          document.body.innerText.includes("The lighthouse goes dark") &&
          document.body.innerText.includes("POV Mara"),
        "chapter details",
      );
      await shot("outline-dark", "dark");
      await shot("outline-light", "light");
      await emit("passed");
      return;
    }
    if (window.journeyPhase === "outline-reopen") {
      // Without a remembered chapter, the project opens at the start of its reading order.
      localStorage.removeItem("chapter:" + window.journeyLibrary + "/Book");
      await click("Book");
      await wait(
        () => document.querySelector("h1")?.textContent === "Gamma",
        "saved reading order opens the first chapter",
      );
      await click("Files");
      await click("Outline");
      await wait(
        () => outlineTitles().join() === "Gamma,Beta,Alpha,Aardvark",
        "outside file appended after relaunch",
      );
      await wait(
        () =>
          document
            .querySelector(".book-progress p")
            ?.textContent.startsWith("1 of 4") &&
          document.body.innerText.includes("The lighthouse goes dark"),
        "outline details after relaunch",
      );
      await click("Beta");
      await wait(
        () => document.querySelector("h1")?.textContent === "Beta",
        "open Beta",
      );
      await click("Rename chapter");
      await input("[role=dialog] input", "Bravo");
      await click("Rename", sheet());
      await wait(() => !sheet(), "rename closed");
      await click("Files");
      await click("Outline");
      await wait(
        () =>
          outlineTitles().join() === "Gamma,Bravo,Alpha,Aardvark" &&
          document.body.innerText.includes("POV Mara"),
        "order and details follow a rename",
      );
      await shot("outline-phone-dark", "dark");
      await click("Edit details for Bravo");
      await shot("outline-sheet-light", "light");
      await click("Cancel", sheet());
      await click("Files");
      await shot("files-phone-light");
      await emit("passed");
      return;
    }
    if (window.journeyPhase === "outline-tablet") {
      await click("Book");
      await click("Outline", document.querySelector(".sidebar"));
      await wait(() => outlineTitles().length === 4, "tablet outline");
      await shot("outline-tablet-dark", "dark");
      await shot("outline-tablet-light", "light");
      document.documentElement.dataset.theme = "system";
      await emit("passed");
      return;
    }
    const today = () => {
      const d = new Date();
      return [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, "0"),
        String(d.getDate()).padStart(2, "0"),
      ].join("-");
    };
    const readout = () =>
      document
        .querySelector(".goal-readout")
        ?.textContent.replace(/\s+/g, " ")
        .trim();
    const tile = (label) =>
      [...document.querySelectorAll(".goals-section .metrics > div")]
        .find((e) => e.querySelector("small")?.textContent === label)
        ?.querySelector("strong")?.textContent;
    if (window.journeyPhase === "goals") {
      localStorage.removeItem("goals");
      localStorage.removeItem("goal-celebrated");
      await click("Novel");
      await wait(() => readout() === "Set a daily goal", "goal prompt");
      await click("Set a daily goal");
      const fields = () => sheet().querySelectorAll("input");
      const set = (field, value) => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set.call(field, value);
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.dispatchEvent(new Event("change", { bubbles: true }));
      };
      await wait(
        () => sheet()?.querySelectorAll("input").length === 3,
        "goal form",
      );
      set(fields()[0], "5");
      set(fields()[1], "20");
      const d = new Date();
      d.setDate(d.getDate() + 3);
      const deadline = [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, "0"),
        String(d.getDate()).padStart(2, "0"),
      ].join("-");
      set(fields()[2], deadline);
      await shot("goals-sheet-dark", "dark");
      await click("Save goals", sheet());
      await wait(
        () => readout() === "0 / 5 net words today",
        "imported text is not today's progress",
      );
      const ed = editor();
      ed.focus();
      const range = document.createRange();
      range.selectNodeContents(ed.querySelector("p"));
      range.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      document.execCommand("insertText", false, " five six seven eight nine");
      await wait(() => readout() === "5 / 5 net words today · 1", "goal met");
      await wait(
        () =>
          document
            .querySelector(".toast")
            ?.textContent.includes("Daily goal met: 5 net words."),
        "celebration",
      );
      await shot("goal-toast-dark", "dark");
      await click("Dismiss", document.querySelector(".toast"));
      await wait(() => !document.querySelector(".toast"), "dismissed");
      await click("Outline", document.querySelector(".sidebar"));
      await wait(
        () =>
          document
            .querySelector(".target-line")
            ?.textContent.startsWith(
              "9 of 20 words (45%) · 3 words a day, including today, to finish by",
            ),
        "pace from words on disk",
      );
      await click("Stats");
      await wait(
        () =>
          tile("Current streak") === "1 day" &&
          tile("Goal met, last 28 days") === "1 day" &&
          tile("Today") === "5 / 5",
        "goal history",
      );
      await shot("goals-stats-dark", "dark");
      await shot("goals-stats-light", "light");
      document.documentElement.dataset.theme = "system";
      await emit("passed");
      return;
    }
    if (window.journeyPhase === "goals-reopen") {
      await click("Novel");
      await wait(
        () => readout() === "5 / 5 net words today · 1",
        "goal progress after relaunch",
      );
      await delay(600);
      if (document.querySelector(".toast"))
        throw Error("Celebration repeated after relaunch");
      await click("Stats");
      await wait(() => tile("Longest streak") === "1 day", "streak persists");
      await shot("goals-stats-phone", "dark");
      await click("Edit goals");
      await wait(
        () => sheet()?.querySelector("input").value === "5",
        "goal saved",
      );
      await shot("goals-sheet-phone", "light");
      document.documentElement.dataset.theme = "system";
      await emit("passed");
      return;
    }
    const typeAtEnd = (words) => {
      const ed = editor();
      ed.focus();
      const range = document.createRange();
      range.selectNodeContents([...ed.querySelectorAll("p")].pop());
      range.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      document.execCommand("insertText", false, words);
    };
    const timer = () =>
      document.querySelector(".sprint-timer")?.getAttribute("aria-label") ?? "";
    const summaryTile = (label) =>
      [...document.querySelectorAll(".sprint-metrics > div")]
        .find((e) => e.querySelector("small")?.textContent === label)
        ?.querySelector("strong")?.textContent;
    const compare = () =>
      document.querySelector(".sprint-compare")?.textContent ?? "";
    if (window.journeyPhase === "sprint") {
      await click("Novel");
      await wait(editor, "chapter");
      await click("Writing sprint");
      await wait(() => sheet()?.querySelector(".sprint-presets"), "presets");
      await shot("sprint-sheet-dark", "dark");
      await click("15minutes", sheet());
      await wait(() => timer().startsWith("Sprint, 1"), "countdown running");
      typeAtEnd(" four five");
      await shot("sprint-timer-light", "light");
      await click(timer());
      await click("Pause", sheet());
      await wait(() => timer().startsWith("Sprint paused, "), "paused");
      const held = timer();
      await delay(1200);
      if (timer() !== held) throw Error("Paused countdown kept moving");
      typeAtEnd(" six");
      await click(timer());
      await click("Resume", sheet());
      await wait(() => timer().startsWith("Sprint, "), "resumed");
      typeAtEnd(" seven eight nine");
      await click(timer());
      await click("End now", sheet());
      await wait(() => summaryTile("Net words") === "+5", "pause excluded");
      if (summaryTile("Characters typed") !== "27")
        throw Error("Typed characters " + summaryTile("Characters typed"));
      if (!compare().startsWith("Your first sprint."))
        throw Error("First sprint compared: " + compare());
      if (document.querySelector(".sprint-timer"))
        throw Error("Timer left after the sprint ended");
      await shot("sprint-summary-dark", "dark");
      await click("Done", sheet());
      // A custom-length sprint that runs out while the app is closed.
      await click("Writing sprint");
      await input(".sprint-custom input", "1");
      await click("Start", sheet());
      await wait(
        () =>
          timer().startsWith("Sprint, 1:00") ||
          timer().startsWith("Sprint, 0:5"),
        "custom length",
      );
      await delay(300);
      const typedAt = Date.now();
      typeAtEnd(" ten eleven");
      const running = JSON.parse(localStorage.getItem("sprint"));
      running.planned = 2400;
      running.segments = [{ from: typedAt - 300 }];
      localStorage.setItem("sprint", JSON.stringify(running));
      await delay(2500);
      document.documentElement.dataset.theme = "system";
      await emit("passed");
      return;
    }
    if (window.journeyPhase === "sprint-reopen") {
      await wait(
        () => sheet()?.textContent.includes("Sprint complete"),
        "sprint finished while closed",
      );
      await wait(() => summaryTile("Net words") === "+2", "relaunch summary");
      if (
        compare() !==
        "3 words below your average of 5 net words across 1 earlier sprint."
      )
        throw Error("Comparison: " + compare());
      await shot("sprint-summary-phone", "light");
      await click("Done", sheet());
      await wait(() => !sheet(), "summary closed");
      await click("Novel");
      await wait(editor, "chapter");
      await click("Writing sprint");
      await click("15minutes", sheet());
      await wait(() => timer().startsWith("Sprint, 1"), "third sprint");
      typeAtEnd(" twelve");
      await delay(1500);
      document.documentElement.dataset.theme = "system";
      await emit("passed");
      return;
    }
    if (window.journeyPhase === "sprint-resume") {
      await wait(
        () => /^Sprint, 1[34]:\d\d left$/.test(timer()),
        "sprint still running after relaunch",
      );
      if (sheet()) throw Error("Finished sprint summarized again");
      await click("Novel");
      await wait(editor, "chapter");
      typeAtEnd(" thirteen fourteen");
      await click(timer());
      await shot("sprint-running-tablet", "dark");
      await click("End now", sheet());
      await wait(
        () => summaryTile("Net words") === "+3",
        "words before and after relaunch, counted once",
      );
      await click("Done", sheet());
      await click("Stats");
      await wait(
        () => document.querySelectorAll(".sprint-row").length === 3,
        "sprints listed",
      );
      await shot("sprint-stats-light", "light");
      await shot("sprint-stats-dark", "dark");
      document.documentElement.dataset.theme = "system";
      await emit("passed");
      return;
    }
    // The test window may be hidden, where transitions never advance; check the end states.
    if (window.journeyPhase.startsWith("focus")) {
      const still = document.createElement("style");
      still.textContent =
        "*, *::before, *::after { transition: none !important; }";
      document.head.append(still);
    }
    const shell = () => document.querySelector(".shell");
    const chrome = () => shell().dataset.chrome;
    const press = (key, target = document.activeElement, mods = {}) =>
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, ...mods }),
      );
    const settled = (rect) => {
      const box = document.querySelector(".content").getBoundingClientRect();
      const ratio = innerWidth < 640 ? 0.4 : 0.45;
      const target = box.top + box.height * ratio;
      return Math.abs((rect.top + rect.bottom) / 2 - target) < 24;
    };
    const caretRect = () =>
      getSelection().getRangeAt(0).getBoundingClientRect();
    const typeKey = (words) => {
      press("a");
      document.execCommand("insertText", false, words);
    };
    if (window.journeyPhase === "focus") {
      for (const k of ["focus", "focus.dim", "focus.typewriter"])
        localStorage.removeItem(k);
      await click("Novel");
      await wait(editor, "chapter");
      await click("Focus mode");
      await wait(
        () =>
          shell().dataset.focus === "true" &&
          document
            .querySelector("[aria-label='Focus mode']")
            .getAttribute("aria-pressed") === "true",
        "focus on",
      );
      const ed = editor();
      ed.focus();
      await delay(150);
      const target = ed.querySelectorAll("p")[15];
      const range = document.createRange();
      range.selectNodeContents(target);
      range.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      await delay(100);
      typeKey(" more");
      await wait(() => chrome() === "hidden", "typing hides chrome");
      await wait(
        () =>
          getComputedStyle(document.querySelector(".sidebar")).opacity ===
            "0" &&
          getComputedStyle(document.querySelector(".tools")).opacity === "0" &&
          getComputedStyle(document.querySelector(".workspace-location"))
            .opacity === "0",
        "sidebar, breadcrumb and toolbar faded",
      );
      await wait(
        () =>
          document.querySelector(".tiptap .is-current") ===
            ed.querySelectorAll("p")[15] &&
          getComputedStyle(ed.querySelectorAll("p")[3]).opacity === "0.32",
        "other paragraphs dimmed",
      );
      await wait(() => settled(caretRect()), "typewriter height");
      await shot("focus-desktop-dark", "dark");
      await shot("focus-desktop-light", "light");
      press("Escape");
      await wait(() => chrome() === "shown", "Escape reveals");
      typeKey(" again");
      await wait(() => chrome() === "hidden", "hidden again");
      // A scroll under a still pointer is not a reveal; a real move is.
      for (const screenX of [400, 400])
        document.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerType: "mouse",
            screenX,
            screenY: 300,
            bubbles: true,
          }),
        );
      await delay(100);
      if (chrome() !== "hidden") throw Error("A still pointer revealed chrome");
      document.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerType: "mouse",
          screenX: 440,
          screenY: 300,
          bubbles: true,
        }),
      );
      await wait(() => chrome() === "shown", "pointer reveals");
      await shot("focus-revealed-light", "light");
      // Markdown source keeps the same focus behaviour.
      await click("Markdown source");
      const area = await wait(
        () => document.querySelector("textarea.source"),
        "source",
      );
      area.focus();
      const at = area.value.indexOf("Paragraph 20") + 5;
      area.setSelectionRange(at, at);
      area.dispatchEvent(new Event("select", { bubbles: true }));
      press("a", area);
      document.execCommand("insertText", false, "Y");
      await wait(() => chrome() === "hidden", "source typing hides chrome");
      await wait(() => {
        const shade = document.querySelector(".source-shade");
        if (!shade || shade.dataset.dim !== "true") return false;
        const dim = [...shade.querySelectorAll(".dim")]
          .map((e) => e.textContent)
          .join("");
        return (
          !dim.includes("ParagYraph 20") &&
          dim.includes("Paragraph 19") &&
          area.classList.contains("shaded")
        );
      }, "source paragraphs dimmed");
      await wait(
        () =>
          settled(
            document
              .querySelector(".source-shade span:not(.dim)")
              .getBoundingClientRect(),
          ),
        "source typewriter height",
      );
      await shot("focus-source-dark", "dark");
      press("Escape", area);
      await click("Rich text");
      await wait(editor, "back to rich text");
      press("F", document.body, { metaKey: true, shiftKey: true });
      await wait(() => shell().dataset.focus === "false", "shortcut off");
      press("F", document.body, { metaKey: true, shiftKey: true });
      await wait(() => shell().dataset.focus === "true", "shortcut on");
      // Let WebKit write device storage before the process quits.
      await delay(1000);
      document.documentElement.dataset.theme = "system";
      await emit("passed");
      return;
    }
    if (window.journeyPhase.startsWith("snapshot")) {
      const reopen = window.journeyPhase === "snapshot-reopen";
      const earlier = "The harbour lights came on.Gulls.";
      const later = "The harbour lights came on.Gulls. A late addition.";
      const choose = (match) => {
        const select = sheet().querySelector(".from-row select");
        const option = Array.from(select.options).find((o) =>
          o.textContent.startsWith(match),
        );
        if (!option) throw Error("No version " + match);
        select.value = option.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const restoreFrom = async (match, expected) => {
        await click("Compare edits");
        await wait(
          () => sheet()?.querySelector(".from-row select"),
          "versions",
        );
        choose(match);
        await delay(150);
        await click("Restore the version chosen in From", sheet());
        await wait(
          () => sheet()?.textContent.includes("Restore this version?"),
          "confirm",
        );
        await shot(
          "snapshot-confirm-" + (reopen ? "phone-dark" : "light"),
          reopen ? "dark" : "light",
        );
        await click("Restore", sheet());
        await wait(
          () => !sheet() && editor()?.textContent === expected,
          "restored text",
        );
      };
      await click("Novel");
      if (!reopen) {
        await wait(() => editor()?.textContent === earlier, "seeded chapter");
        await click("Compare edits");
        await click("Take snapshot", sheet());
        await input("[role=dialog] input", "Before the big rewrite");
        await click("Save snapshot", sheet());
        await wait(
          () =>
            sheet()?.querySelector("[role=status]")?.textContent ===
            "Saved snapshot “Before the big rewrite”.",
          "named snapshot",
        );
        await click("Take snapshot", sheet());
        await input("[role=dialog] input", "Before the big rewrite");
        await click("Save snapshot", sheet());
        await wait(
          () => sheet()?.querySelector(".from-row select"),
          "same snapshot again",
        );
        await click("Close", sheet());
        await wait(() => !sheet(), "compare closes");
        const ed = editor();
        ed.focus();
        await delay(150);
        const last = ed.querySelectorAll("p")[1];
        const range = document.createRange();
        range.selectNodeContents(last);
        range.collapse(false);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        document.execCommand("insertText", false, " A late addition.");
        await wait(() => ed.textContent === later, "typing after the snapshot");
        const node = ed.querySelectorAll("p")[1].firstChild;
        const at = node.textContent.indexOf("late addition");
        const pick = document.createRange();
        pick.setStart(node, at);
        pick.setEnd(node, at + "late addition".length);
        getSelection().removeAllRanges();
        getSelection().addRange(pick);
        document.dispatchEvent(new Event("selectionchange"));
        await delay(150);
        await click("Add note");
        await input("[role=dialog] textarea", "Cut this?");
        await click("Save highlight");
        // Narrower windows show the notes rail as an overlay after saving a note.
        await wait(
          () => !sheet() || sheet().textContent.includes("Cut this?Edit note"),
          "note saved",
        );
        if (sheet()) await click("Close", sheet());
        await wait(() => !sheet(), "notes closed");
        await click("Compare edits");
        await wait(
          () => sheet()?.querySelector(".from-row select"),
          "versions listed",
        );
        await shot("snapshot-compare-dark", "dark");
        await click("Close", sheet());
        await restoreFrom("Snapshot · Before the big rewrite", earlier);
        await wait(
          () =>
            document
              .querySelector(".restore-notice")
              ?.textContent.startsWith("Restored “Before the big rewrite”."),
          "restore message",
        );
        await shot("snapshot-restored", "light");
        await click("Dismiss", document.querySelector(".restore-notice"));
        await wait(
          () => !document.querySelector(".restore-notice"),
          "notice dismissed",
        );
        await click("Outline", document.querySelector(".sidebar"));
        await click("Snapshot");
        await input("[role=dialog] input", "Draft one");
        await click("Save snapshot", sheet());
        await wait(
          () =>
            document
              .querySelector(".snapshot-line")
              ?.textContent.startsWith("Latest snapshot: Draft one, "),
          "project snapshot",
        );
        await shot("snapshot-outline-light", "light");
      } else {
        await wait(
          () => editor()?.textContent === earlier,
          "restore kept after relaunch",
        );
        // Undo the restore from the automatic snapshot it took.
        await restoreFrom("Before restoring “Before the big rewrite”", later);
      }
      await delay(1000);
      await emit("passed");
      return;
    }
    if (window.journeyPhase.startsWith("replace")) {
      const reopen = window.journeyPhase === "replace-reopen";
      const panel = () => document.querySelector(".replace-panel");
      const summary = () =>
        panel()?.querySelector(".replace-summary")?.textContent ?? "";
      await click("Novel");
      await wait(
        () => editor()?.textContent.startsWith("The "),
        "Storm opens first",
      );
      await click("Search");
      await input("input[type=search]", "harbour");
      if (!panel()) await click("Replace");
      await wait(panel, "replace fields");
      if (!reopen) {
        await input('input[aria-label="Replace with"]', "port");
        const whole = Array.from(panel().querySelectorAll("label.check"))
          .find((l) => l.textContent.includes("Whole words"))
          .querySelector("input");
        if (!whole.checked) whole.click();
        // "harbour" twice in Storm and "Harbour" in Arrival; "harbourside" isn't a whole word.
        await wait(
          () => summary().startsWith("3 matches in 2 chapters"),
          "preview",
        );
        await shot("replace-preview-light", "light");
        Array.from(panel().querySelectorAll(".match-row"))
          .find((r) => r.textContent.includes("anna at the"))
          .querySelector("input")
          .click();
        await wait(() => summary().includes("2 chosen"), "left one out");
        await click("Replace 2", panel());
        await wait(
          () => sheet()?.textContent.includes("Replace 2 matches?"),
          "confirm",
        );
        await shot("replace-confirm-dark", "dark");
        await click("Replace", sheet());
        await wait(
          () =>
            !sheet() &&
            panel().querySelector(".replace-done")?.textContent ===
              "Replaced 2 matches in 1 chapter.",
          "replaced",
        );
        await wait(
          () =>
            panel()
              .querySelector(".replace-last")
              ?.textContent.startsWith(
                "Last replacement: “harbour” → “port”, 2 matches,",
              ),
          "undo offered",
        );
        await wait(
          () => summary().startsWith("1 match in 1 chapter"),
          "the match left out is still there",
        );
        await shot("replace-done-light", "light");
        await click("Write");
        await wait(
          () => editor()?.textContent.startsWith("The port lights came on by"),
          "the open chapter shows the replacement",
        );
      } else {
        await wait(
          () => panel().querySelector(".replace-last"),
          "undo after relaunch",
        );
        await shot("replace-undo-phone-dark", "dark");
        await click("Undo", panel());
        await wait(
          () =>
            panel().querySelector(".replace-done")?.textContent ===
            "Put back 1 chapter as it was before replacing “harbour”.",
          "undone",
        );
        await wait(() => !panel().querySelector(".replace-last"), "undo used");
      }
      await delay(1000);
      await emit("passed");
      return;
    }
    if (window.journeyPhase.startsWith("ideas")) {
      const reopen = window.journeyPhase === "ideas-reopen";
      const view = () => document.querySelector(".view.ideas");
      const rows = () =>
        Array.from(view()?.querySelectorAll(".idea-row") ?? []).map(
          (r) => r.querySelector(".idea-text").textContent,
        );
      const notice = () =>
        view()?.querySelector(".idea-notice")?.textContent ?? "";
      const pick = (e, value) => {
        Object.getOwnPropertyDescriptor(
          HTMLSelectElement.prototype,
          "value",
        ).set.call(e, value);
        e.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const capture = async (idea, tags, shortcut) => {
        await input("textarea[aria-label=Idea]", idea);
        await input("input[aria-label=Tags]", tags);
        if (shortcut)
          document.querySelector("textarea[aria-label=Idea]").dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "Enter",
              metaKey: true,
              bubbles: true,
            }),
          );
        else await click("Save idea");
        await wait(() => rows().includes(idea), "saved " + idea);
      };
      const openIdea = async (idea) => {
        Array.from(view().querySelectorAll(".idea-row"))
          .find((r) => r.textContent.includes(idea))
          .click();
        await wait(() => sheet()?.textContent.includes(idea), "idea sheet");
      };
      // Files the open idea, choosing where it goes, and waits for the inbox to say where it went.
      const file = async (kind, done, choose) => {
        await click("File in a project", sheet());
        await wait(() => sheet()?.querySelector(".idea-file"), "file form");
        sheet().querySelector(`input[type=radio][value=${kind}]`).click();
        await delay(150);
        if (choose) await choose();
        await click("File idea", sheet());
        await wait(() => !sheet() && notice().includes(done), done);
      };
      await click("Ideas");
      await wait(view, "idea inbox");
      if (!reopen) {
        if (rows().length) throw Error("inbox should start empty");
        await capture(
          "The lighthouse keeper never learned to swim.",
          "harbour, Ann",
        );
        await capture("Gulls follow the ferry out.", "");
        await capture("Ann keeps a ledger of storms.", "#Ann", true);
        await capture("A bell rings under the water.", "harbour");
        await capture("Rain on the slate roofs.", "weather");
        if (rows()[0] !== "Rain on the slate roofs.")
          throw Error("newest first: " + rows());
        await click("#harbour");
        await wait(() => rows().length === 2, "tag filter");
        await shot("ideas-filter-light", "light");
        await click("All");
        await wait(() => rows().length === 5, "all ideas");
        await shot("ideas-inbox-light", "light");
        await shot("ideas-inbox-dark", "dark");
        // The existing search finds ideas and opens them in the inbox.
        await click("Search");
        await input("input[type=search]", "lighthouse");
        const result = await wait(
          () =>
            Array.from(document.querySelectorAll(".results button")).find((b) =>
              b.querySelector("small")?.textContent.startsWith("Ideas / "),
            ),
          "idea search result",
        );
        result.click();
        await wait(
          () => sheet()?.textContent.includes("The lighthouse keeper"),
          "idea opened from search",
        );
        await shot("ideas-sheet-dark", "dark");
        await click("File in a project", sheet());
        await wait(() => sheet()?.querySelector(".idea-file"), "file form");
        await shot("ideas-file-dark", "dark");
        await shot("ideas-file-light", "light");
        await click("Back", sheet());
        await file(
          "chapter",
          "Filed in Novel as the chapter “The lighthouse keeper never learned to swim”.",
        );
        await openIdea("Gulls follow the ferry out.");
        await file("note", "Filed in Novel as the note “Gulls”.", () =>
          input("[role=dialog] input[required]", "Gulls"),
        );
        await openIdea("Ann keeps a ledger of storms.");
        await file(
          "entity",
          "Added to Ann in the story bible of Novel.",
          async () => {
            await wait(
              () =>
                Array.from(sheet().querySelectorAll("select option")).some(
                  (o) => o.textContent === "Ann",
                ),
              "entries listed",
            );
          },
        );
        await openIdea("A bell rings under the water.");
        await file("append", "Added to the end of “Storm” in Novel.", () => {
          const chapter = sheet().querySelectorAll("select")[1];
          const storm = Array.from(chapter.options).find(
            (o) => o.textContent === "Storm",
          ).value;
          pick(chapter, storm);
        });
        if (rows().join() !== "Rain on the slate roofs.")
          throw Error("filed ideas leave the inbox: " + rows());
        await shot("ideas-filed-light", "light");
        await click("Open");
        await wait(
          () => editor()?.textContent.includes("A bell rings under the water."),
          "idea at the end of Storm",
        );
        await click("Passage notes");
        await wait(
          () =>
            document.body.innerText.includes("From an idea written") &&
            document.body.innerText.includes("#idea"),
          "margin note with the idea's time",
        );
        await shot("ideas-note-light", "light");
        if (sheet()) await click("Close", sheet());
      } else {
        await wait(() => rows().length === 1, "unfiled idea kept");
        if (rows()[0] !== "Rain on the slate roofs.")
          throw Error("kept idea: " + rows());
        await shot("ideas-phone-light", "light");
        await shot("ideas-phone-dark", "dark");
        await openIdea("Rain on the slate roofs.");
        await shot("ideas-sheet-phone-dark", "dark");
        await click("File in a project", sheet());
        await wait(() => sheet()?.querySelector(".idea-file"), "file form");
        await shot("ideas-file-phone-light", "light");
        await click("Back", sheet());
        await click("Delete", sheet());
        await wait(
          () => !sheet() && notice().includes("Idea deleted."),
          "deleted",
        );
        if (rows().length) throw Error("deleted idea still listed");
        await click("Undo");
        await wait(() => rows().length === 1, "undo delete");
        // The chapter made from an idea shows when the idea was written.
        await click("Projects");
        await click("Novel");
        await wait(editor, "project open");
        if (innerWidth < 640) await click("Files");
        await click("Outline");
        await wait(
          () => document.body.textContent.includes("From an idea written"),
          "outline shows the idea's time",
        );
      }
      await delay(500);
      await emit("passed");
      return;
    }
    if (window.journeyPhase.startsWith("prose")) {
      const reopen = window.journeyPhase === "prose-reopen";
      if (!reopen) localStorage.removeItem("prose.project");
      const section = () => document.querySelector(".prose-section");
      const metric = (label) =>
        Array.from(section()?.querySelectorAll(".metrics > div") ?? [])
          .find((d) => d.querySelector("small")?.textContent === label)
          ?.querySelector("strong")?.textContent;
      const text = () => section()?.textContent ?? "";
      const project = () => section().querySelectorAll("select")[0];
      await click("Stats");
      await wait(section, "prose section");
      if (!reopen) {
        const novel = Array.from(project().options).find(
          (o) => o.textContent === "Novel",
        ).value;
        Object.getOwnPropertyDescriptor(
          HTMLSelectElement.prototype,
          "value",
        ).set.call(project(), novel);
        project().dispatchEvent(new Event("change", { bubbles: true }));
      }
      // Storm (36 words) and Arrival (60 words), counted by the rules in tests/prose.test.ts.
      await wait(() => metric("Words counted") === "96", "project totals");
      section().scrollIntoView();
      if (metric("Dialogue") !== "5% of words")
        throw Error("dialogue: " + metric("Dialogue"));
      await wait(
        () =>
          text().includes("Ann4 words · 80%") &&
          text().includes("took a deep breath2 times") &&
          text().includes("20% of dialogue isn’t credited to anyone."),
        "dialogue credited to Ann and repeated phrases",
      );
      if (!reopen) {
        await shot("prose-project-light", "light");
        await shot("prose-project-dark", "dark");
        const arrival = Array.from(
          section().querySelectorAll(".prose-chapters button"),
        ).find((b) => b.textContent.startsWith("Arrival"));
        arrival.click();
        await wait(() => metric("Words counted") === "60", "one chapter");
        await wait(
          () =>
            text().includes(
              "Below grade 1. Reading ease about 115 (very easy).",
            ),
          "chapter readability",
        );
        await shot("prose-chapter-light", "light");
      } else {
        await shot("prose-phone-dark", "dark");
        await shot("prose-phone-light", "light");
      }
      await delay(500);
      await emit("passed");
      return;
    }
    if (window.journeyPhase.startsWith("bible")) {
      const reopen = window.journeyPhase === "bible-reopen";
      const gull = () =>
        editor()?.querySelector('a[href="sonder:entity/ent-gull"]');
      const title = () => sheet()?.querySelector("h2")?.textContent;
      const sheetText = () => sheet()?.textContent ?? "";
      const openBible = async () => {
        if (innerWidth < 640) await click("Files");
        await click("Story bible");
        await wait(
          () => document.querySelector(".bible .entity-row"),
          "story bible list",
        );
      };
      const row = (name) =>
        Array.from(document.querySelectorAll(".entity-row")).find((r) =>
          r.textContent.startsWith(name),
        );
      await click("Novel");
      await wait(
        () =>
          editor()?.textContent.startsWith(
            reopen ? "Ann Marlow climbed" : "Ann Hale climbed",
          ),
        "Storm opens first",
      );
      if (!reopen) {
        const ed = editor();
        ed.focus();
        await delay(150);
        const range = document.createRange();
        range.selectNodeContents(ed.querySelector("p"));
        range.collapse(false);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        document.execCommand("insertText", false, " Later @gu");
        const menu = await wait(
          () => document.querySelector(".mention-menu"),
          "@ suggests entries",
        );
        if (!menu.textContent.includes("Gull Point"))
          throw Error("menu: " + menu.textContent);
        await shot("bible-menu-light", "light");
        ed.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        );
        await wait(
          () => gull()?.textContent === "Gull Point",
          "Enter inserts a mention",
        );
        await wait(
          () => !document.querySelector(".mention-menu"),
          "menu closes",
        );
        document.execCommand("insertText", false, "and @Nobody.");
        await delay(300);
        if (document.querySelector(".mention-menu"))
          throw Error("an unknown name offered entries");
        await wait(
          () =>
            ed
              .querySelector("p")
              .textContent.endsWith("Later Gull Point and @Nobody."),
          "unknown @text stays plain",
        );
        gull().dispatchEvent(
          new PointerEvent("pointerover", {
            pointerType: "mouse",
            bubbles: true,
          }),
        );
        await wait(
          () =>
            document
              .querySelector(".mention-card")
              ?.textContent.includes("Where the lighthouse stands."),
          "hover card",
        );
        await shot("bible-card-dark", "dark");
        gull().dispatchEvent(
          new PointerEvent("pointerdown", {
            pointerType: "mouse",
            bubbles: true,
          }),
        );
        gull().click();
        await wait(() => title() === "Gull Point", "click opens the entry");
        await wait(
          () =>
            sheetText().includes(
              "3 mentions in 2 chapters. First in Storm, last in Arrival.",
            ),
          "appearances",
        );
        await shot("bible-entry-light", "light");
        await click("Close", sheet());
        await wait(() => !sheet(), "entry closes");
        await openBible();
        await wait(
          () =>
            row("Ann Hale")?.textContent.includes("2 mentions in 2 chapters"),
          "mention counts in the list",
        );
        await shot("bible-list-light", "light");
        await shot("bible-list-dark", "dark");
        await click("New entry");
        await input("[role=dialog] input", "Mara Quill");
        const fields = () => Array.from(sheet().querySelectorAll("label"));
        const field = (label) =>
          fields()
            .find((l) => l.textContent.trim().startsWith(label))
            .querySelector("input, select, textarea");
        const set = (label, value) => {
          const e = field(label);
          const proto =
            e.tagName === "TEXTAREA"
              ? HTMLTextAreaElement.prototype
              : e.tagName === "SELECT"
                ? HTMLSelectElement.prototype
                : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value").set.call(e, value);
          e.dispatchEvent(new Event("input", { bubbles: true }));
          e.dispatchEvent(new Event("change", { bubbles: true }));
        };
        set("Summary", "Ann's rival.");
        set("Notes", "Runs the ferry.");
        await shot("bible-new-dark", "dark");
        await click("Create entry", sheet());
        await wait(
          () =>
            title() === "Mara Quill" &&
            sheetText().includes("Not mentioned in any chapter yet."),
          "new entry page",
        );
        await click("Close", sheet());
        await wait(() => row("Mara Quill"), "new entry listed");
        row("Ann Hale").click();
        await wait(() => title() === "Ann Hale", "Ann's entry");
        await click("Rename", sheet());
        await input("[role=dialog] input", "Ann Marlow");
        await wait(
          () => sheetText().includes("“Ann Hale” appears 1 time in 1 chapter."),
          "rename preview",
        );
        await shot("bible-rename-dark", "dark");
        await click("Rename and replace 1", sheet());
        await wait(
          () =>
            sheetText().includes(
              "Renamed Ann Hale to Ann Marlow. Updated 1 mention in 1 chapter.",
            ),
          "renamed",
        );
        await wait(() => title() === "Ann Marlow", "sheet shows the new name");
        await click("Close", sheet());
        await wait(() => row("Ann Marlow"), "list shows the new name");
        if (innerWidth < 640) await click("Files");
        await click("Outline");
        await click("Edit details for Storm");
        await input('[role=dialog] input[list="pov-options"]', "Ann Marlow");
        await click("Save", sheet());
        await wait(() => !sheet(), "details saved");
        await wait(
          () =>
            Array.from(document.querySelectorAll(".outline-row")).some((r) =>
              r.textContent.includes("POV Ann Marlow"),
            ),
          "outline shows the POV entry",
        );
      } else {
        await wait(
          () => gull()?.textContent === "Gull Point",
          "the mention survived a relaunch",
        );
        const link = gull();
        link.dispatchEvent(
          new PointerEvent("pointerdown", {
            pointerType: "touch",
            bubbles: true,
            clientX: 10,
            clientY: 10,
          }),
        );
        await delay(700);
        link.dispatchEvent(
          new PointerEvent("pointerup", {
            pointerType: "touch",
            bubbles: true,
          }),
        );
        await wait(
          () => document.querySelector('.mention-card[data-touch="true"]'),
          "long press shows the card",
        );
        await shot("bible-card-phone-dark", "dark");
        await click("Open entry");
        await wait(() => title() === "Gull Point", "card opens the entry");
        await click("Close", sheet());
        await wait(() => !sheet(), "entry closes");
        await openBible();
        await shot("bible-list-phone-light", "light");
        row("Ann Marlow").click();
        await wait(
          () =>
            sheetText().includes("also Ann") &&
            sheetText().includes("Point of view in Storm."),
          "Ann's entry after relaunch",
        );
        await shot("bible-entry-phone-dark", "dark");
        await click("Close", sheet());
        await wait(() => !sheet(), "Ann closes");
        row("Gull Point").click();
        await wait(() => title() === "Gull Point", "Gull Point entry");
        await click("Rename", sheet());
        await input("[role=dialog] input", "Gull Head");
        await wait(
          () =>
            sheetText().includes("“Gull Point” appears 3 times in 2 chapters."),
          "rename preview counts the linked mention too",
        );
        await shot("bible-rename-phone-light", "light");
        await click("Rename and replace 3", sheet());
        await wait(
          () =>
            sheetText().includes(
              "Renamed Gull Point to Gull Head. Updated 3 mentions in 2 chapters.",
            ),
          "renamed",
        );
        await click("Undo", sheet());
        await wait(
          () =>
            sheetText().includes(
              "Renamed back to Gull Point. Put back 2 chapters as they were.",
            ),
          "rename undone",
        );
        await wait(() => title() === "Gull Point", "old name back");
      }
      await delay(1000);
      await emit("passed");
      return;
    }
    if (window.journeyPhase.startsWith("export")) {
      const reopen = window.journeyPhase === "export-reopen";
      if (!reopen)
        for (const k of [
          "author",
          "export.format",
          "export.headings",
          "export.paper",
          "export.include",
        ])
          localStorage.removeItem(k);
      await click("Novel");
      await wait(
        () =>
          document.querySelector(".workspace-location strong")?.textContent ===
          "Part One/Storm.md",
        "first chapter in reading order",
      );
      if (innerWidth < 640) await click("Files");
      await click("Export");
      const rows = () =>
        Array.from(sheet()?.querySelectorAll(".export-preview li") ?? []).map(
          (li) => li.textContent,
        );
      const field = (label) =>
        Array.from(sheet().querySelectorAll("label"))
          .find((l) => l.textContent.trim().startsWith(label))
          .querySelector("input, select");
      const choose = (label, value) => {
        const select = field(label);
        Object.getOwnPropertyDescriptor(
          HTMLSelectElement.prototype,
          "value",
        ).set.call(select, value);
        select.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const status = (label) =>
        Array.from(sheet().querySelectorAll(".status-filter label"))
          .find((l) => l.textContent.startsWith(label))
          .querySelector("input");
      const format = (value) =>
        sheet().querySelector(`input[name=format][value=${value}]`);
      const exported = async (fmt, file) => {
        format(fmt).click();
        await delay(100);
        await click(
          "Export " + (fmt === "md" ? "Markdown" : fmt.toUpperCase()),
          sheet(),
        );
        await wait(
          () =>
            sheet().querySelector("[role=status]")?.textContent.includes(file),
          "saved " + file,
        );
      };
      if (!reopen) {
        await wait(
          () =>
            rows().join("|") ===
            "Chapter 1 · Storm|Chapter 2 · The Long Arrival|Chapter 3 · Harbour",
          "chapters in reading order with titles",
        );
        await input("[role=dialog] input[autocomplete=name]", "Mara Quinn");
        await input("[role=dialog] .export-form > label input", "Low Water");
        status("Idea").click();
        choose("Chapter headings", "words-title");
        await wait(
          () =>
            rows().join("|") ===
            "Chapter One · Storm|Chapter Two · The Long Arrival",
          "Idea chapters left out, spelled numbers",
        );
        await shot("export-sheet-dark", "dark");
        await shot("export-sheet-light", "light");
        await exported("docx", "Low Water.docx");
        await exported("pdf", "Low Water.pdf");
        await exported("epub", "Low Water.epub");
        await exported("md", "Low Water.md");
        await click("Close", sheet());
        await wait(() => !sheet(), "export sheet closes");
        await click("Settings");
        await wait(
          () =>
            document.querySelector(".settings input")?.value === "Mara Quinn",
          "author name in Settings",
        );
        await click("Write");
        await click("Outline", document.querySelector(".sidebar"));
        await button("Export", document.querySelector(".view-heading"));
        await shot("export-outline-light", "light");
      } else {
        // Choices and the author name come back after a relaunch.
        await wait(() => rows().length === 2, "status filter kept");
        if (field("Author name").value !== "Mara Quinn")
          throw Error("Author name not kept");
        if (!format("md").checked) throw Error("Last format not kept");
        if (field("Chapter headings").value !== "words-title")
          throw Error("Heading style not kept");
        if (status("Idea").checked) throw Error("Idea filter not kept");
        status("Idea").click();
        choose("Chapters from", "Part Two");
        await wait(
          () => rows().join("|") === "Chapter One · Harbour",
          "one folder",
        );
        await shot("export-sheet-phone-light", "light");
        await shot("export-sheet-phone-dark", "dark");
        await exported("md", "Novel.md");
      }
      await delay(1000);
      await emit("passed");
      return;
    }
    if (window.journeyPhase === "focus-reopen") {
      await click("Novel");
      await wait(editor, "chapter");
      await wait(
        () => shell().dataset.focus === "true",
        "focus mode after relaunch",
      );
      const ed = editor();
      ed.focus();
      await delay(150);
      const range = document.createRange();
      range.selectNodeContents(ed.querySelectorAll("p")[10]);
      range.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      await delay(100);
      typeKey(" phone");
      await wait(
        () =>
          chrome() === "hidden" &&
          getComputedStyle(document.querySelector(".mobile-nav")).visibility ===
            "hidden",
        "phone tab bar hides",
      );
      await wait(() => settled(caretRect()), "phone typewriter height");
      await shot("focus-phone-dark", "dark");
      ed.blur();
      await wait(() => chrome() === "shown", "leaving the text reveals");
      await click("Settings");
      const dim = await wait(
        () =>
          [...document.querySelectorAll(".preference")].find((l) =>
            l.textContent.startsWith("Dim other paragraphs"),
          ),
        "dim setting",
      );
      await shot("focus-settings-phone", "light");
      const select = dim.querySelector("select");
      select.value = "off";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await click("Write");
      await wait(editor, "chapter again");
      await wait(
        () =>
          !document.querySelector(".dimming") &&
          !document.querySelector(".is-current"),
        "dimming switched off",
      );
      await click("Focus mode");
      await wait(() => shell().dataset.focus === "false", "focus off");
      document.documentElement.dataset.theme = "system";
      await emit("passed");
      return;
    }
    if (window.journeyPhase === "scroll") {
      await click("Long draft");
      await wait(editor, "long chapter opened directly");
      const pane = document.querySelector(".content");
      for (const source of [false, true]) {
        if (source) await click("Markdown source");
        const page = await wait(
          () => document.querySelector(source ? "textarea.source" : ".tiptap"),
          "long chapter",
        );
        const y = page.getBoundingClientRect().top;
        pane.scrollTop = 600;
        if (page.getBoundingClientRect().top > y - 590 || page.scrollTop !== 0)
          throw Error("Manuscript did not travel with the workspace");
        pane.scrollTop = pane.scrollHeight;
        if (
          page.getBoundingClientRect().bottom >
            pane.getBoundingClientRect().bottom ||
          page.scrollHeight > page.clientHeight + 2
        )
          throw Error("Manuscript end clipped");
        pane.scrollTop = 0;
      }
      // The pinned toolbar shares the header's blur, so one feather ends below both.
      pane.scrollTop = 600;
      pane.dispatchEvent(new Event("scroll"));
      const tools = document.querySelector(".tools");
      await wait(() => tools.dataset.pinned === "true", "pinned toolbar");
      const material = document.querySelector(
        ".workspace-bar > .scroll-material",
      );
      await wait(
        () =>
          getComputedStyle(material).display === "block" &&
          material.getBoundingClientRect().bottom >
            tools.getBoundingClientRect().bottom + 16,
        "one continuous header material",
      );
      if (tools.querySelector(".scroll-material"))
        throw Error("Toolbar draws a second blur layer");
      pane.scrollTop = 0;
      await emit("passed");
      return;
    }
    if (window.journeyPhase === "fixture") {
      await click("Stats");
      const value = (label) =>
        Array.from(document.querySelectorAll(".metrics>div"))
          .find((e) => e.querySelector("small")?.textContent === label)
          ?.querySelector("strong")?.textContent;
      for (const [label, expected] of Object.entries({
        "Characters typed": "8",
        "Net words": "+3",
        "Characters per minute": "24",
        "Words per minute": "6",
        "Revision churn": "33.3%",
        "Paragraphs produced": "2",
        Sessions: "2",
      }))
        await wait(
          () => value(label) === expected,
          label + " expected " + expected,
        );
      const chart = document.querySelector(".calendar").closest("article");
      for (const width of [216, 260, 367, 480]) {
        chart.style.width = width + "px";
        const last = chart
            .querySelector(".calendar button:last-child")
            .getBoundingClientRect(),
          bounds = chart.getBoundingClientRect();
        if (
          chart.scrollWidth > chart.clientWidth + 1 ||
          chart.scrollHeight > chart.clientHeight + 1 ||
          last.right > bounds.right ||
          getComputedStyle(chart).overflow === "auto"
        )
          throw Error("Calendar overflow at " + width + "px");
      }
      chart.style.removeProperty("width");
      await click("Filter statistics");
      const sel = document.querySelector(
        'select[aria-label="Statistics project"]',
      );
      sel.selectedIndex = 1;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await click("Done");
      await wait(() => value("Characters typed") === "5", "project filter");
      await emit("passed");
      return;
    }
    const project = "Sonder QA " + Date.now();
    localStorage.setItem("journey-project", project);
    await name("New project", project, "Create project");
    await name("New folder", "Drafts", "Create");
    await name("New chapter", "Tides", "Create");
    const ed = await wait(() => editor(), "editor");
    ed.focus();
    document.execCommand("insertText", false, text);
    await wait(() => ed.textContent === text, "typing");
    let range = document.createRange();
    range.selectNodeContents(ed.querySelector("p"));
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    await delay(150);
    await click("Bold");
    await wait(() => ed.querySelector("strong"), "rich formatting");
    await click("Add note");
    await input("[role=dialog] textarea", "Keep the opening");
    await input("[role=dialog] input", "motif");
    await click("Save highlight");
    await wait(
      () => document.body.innerText.includes("Keep the opening"),
      "annotation",
    );
    await click("Search");
    await input("input[type=search]", "motif");
    await wait(
      () => document.querySelector(".results button"),
      "SQLite search",
    );
    document.querySelector(".results button").click();
    await wait(() => editor()?.textContent === text, "search navigation");
    await click("Stats");
    await wait(
      () =>
        document.querySelector(".stats > .metrics strong")?.textContent ===
        String(text.length),
      "direct character count",
    );
    await click("Write");
    await click("Chapter 1.md", document.querySelector(".sidebar"));
    await wait(() => editor()?.textContent === "", "switch to root chapter");
    await click("Tides.md", document.querySelector(".sidebar"));
    await wait(
      () => editor()?.textContent === text,
      "switch to nested chapter",
    );
    const drafts = await button("Drafts", document.querySelector(".sidebar"));
    if (drafts.getAttribute("aria-expanded") !== "true")
      throw Error("Folder of the open chapter is collapsed");
    await click("Drafts", document.querySelector(".sidebar"));
    await wait(
      () =>
        drafts.getAttribute("aria-expanded") === "false" &&
        drafts.closest(".folder").querySelector(".folder-children").inert,
      "collapse folder",
    );
    await click("Drafts", document.querySelector(".sidebar"));
    await wait(
      () => !drafts.closest(".folder").querySelector(".folder-children").inert,
      "expand folder",
    );
    await click("Projects");
    await click(project);
    await wait(() => editor()?.textContent === text, "resume last chapter");
    await emit("passed");
  } catch (e) {
    await emit(String(e));
  }
})();
