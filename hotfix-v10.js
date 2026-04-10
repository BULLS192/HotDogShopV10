
(function () {
  async function waitForReady(maxMs = 15000) {
    const start = Date.now();
    while (Date.now() - start < maxMs) {
      const ok =
        typeof window.requireFirebaseDb === "function" &&
        typeof window.decodeFromFirestore === "function" &&
        typeof window.encodeForFirestore === "function";
      if (ok) return true;
      await new Promise(r => setTimeout(r, 200));
    }
    return false;
  }

  function normalizeWeekRecord(rawWeek) {
    if (!rawWeek || typeof rawWeek !== "object") return null;
    const placements = rawWeek.placements && typeof rawWeek.placements === "object" ? rawWeek.placements : {};
    let others = [];
    if (Array.isArray(rawWeek.others)) others = rawWeek.others.map(v => String(v));
    else if (rawWeek.otherPlayers && Array.isArray(rawWeek.otherPlayers)) others = rawWeek.otherPlayers.map(v => String(v));

    return {
      placements: {
        1: placements["1"] ? String(placements["1"]) : "",
        2: placements["2"] ? String(placements["2"]) : "",
        3: placements["3"] ? String(placements["3"]) : "",
        4: placements["4"] ? String(placements["4"]) : ""
      },
      others,
      savedAt: rawWeek.savedAt || new Date().toISOString()
    };
  }

  function mergeWeeksIntoState(targetState, incomingWeeks) {
    if (!targetState.weeks) targetState.weeks = {};
    if (!incomingWeeks || typeof incomingWeeks !== "object") return;
    Object.entries(incomingWeeks).forEach(([weekKey, weekVal]) => {
      const normalized = normalizeWeekRecord(weekVal);
      if (normalized) targetState.weeks[String(weekKey)] = normalized;
    });
  }

  async function rebuildWeeklySeriesFromTournamentHistory() {
    const db = window.requireFirebaseDb();
    const snap = await db.collection("tournamentByWeek").get();
    const rebuilt = {
      weeks: {},
      wildcardDraw: [],
      qualifierBracket: null,
      rebuiltAt: new Date().toISOString(),
      rebuiltFrom: "tournamentByWeek"
    };

    snap.forEach(doc => {
      const decoded = window.decodeFromFirestore(doc.data() || {});
      const wss = decoded.weeklySeriesState;
      if (wss && wss.weeks) mergeWeeksIntoState(rebuilt, wss.weeks);
      const ts = decoded.tournamentState || {};
      if ((!wss || !wss.weeks || !Object.keys(wss.weeks).length) && ts.weeklySeriesState && ts.weeklySeriesState.weeks) {
        mergeWeeksIntoState(rebuilt, ts.weeklySeriesState.weeks);
      }
    });

    return rebuilt;
  }

  async function patchedLoadWeeklySeriesFromFirebase() {
    try {
      if (typeof window.updateFirebaseStatus === "function") {
        window.updateFirebaseStatus("working", "Loading weekly series from Firebase...");
      }

      const db = window.requireFirebaseDb();
      const seriesRef = db.collection("seriesSeasons").doc("hotdogshop-2026");
      const doc = await seriesRef.get();

      let loaded = null;
      if (doc.exists) {
        const decoded = window.decodeFromFirestore(doc.data() || {});
        if (decoded && decoded.weeks && Object.keys(decoded.weeks).length) loaded = decoded;
      }

      if (!loaded) {
        loaded = await rebuildWeeklySeriesFromTournamentHistory();
        if (loaded && loaded.weeks && Object.keys(loaded.weeks).length) {
          await seriesRef.set(window.encodeForFirestore(loaded));
        }
      }

      if (!loaded || !loaded.weeks || !Object.keys(loaded.weeks).length) {
        if (typeof window.updateFirebaseStatus === "function") {
          const cfg = typeof window.getStoredFirebaseConfig === "function" ? window.getStoredFirebaseConfig() : null;
          window.updateFirebaseStatus("connected", cfg ? `Firebase connected: ${cfg.projectId}` : "Firebase connected");
        }
        alert("No weekly series data found in Firebase yet.");
        return;
      }

      window.weeklySeriesState = Object.assign({ weeks: {}, wildcardDraw: [], qualifierBracket: null }, loaded);

      if (typeof window.saveWeeklySeriesState === "function") window.saveWeeklySeriesState();
      if (typeof window.renderWeeklySeriesDashboard === "function") window.renderWeeklySeriesDashboard();
      if (typeof window.loadSelectedSeriesWeekIntoForm === "function") window.loadSelectedSeriesWeekIntoForm();
      if (typeof window.persistTournamentStateSilent === "function") window.persistTournamentStateSilent();

      if (typeof window.updateFirebaseStatus === "function") {
        const cfg = typeof window.getStoredFirebaseConfig === "function" ? window.getStoredFirebaseConfig() : null;
        window.updateFirebaseStatus("connected", cfg ? `Firebase connected: ${cfg.projectId}` : "Firebase connected");
      }
      alert("Weekly series loaded from Firebase.");
    } catch (err) {
      console.error(err);
      if (typeof window.updateFirebaseStatus === "function") window.updateFirebaseStatus("missing", err.message || "Weekly series load failed");
      alert(err.message || "Failed to load weekly series from Firebase.");
    }
  }

  async function patchedSaveTournamentToFirebase() {
    const original = window.__origSaveTournamentToFirebase;
    if (typeof original !== "function") return;
    await original.apply(this, arguments);
    try {
      if (typeof window.saveWeeklySeriesToFirebase === "function") {
        await window.saveWeeklySeriesToFirebase();
      }
    } catch (err) {
      console.error("Weekly series autosave after tournament save failed", err);
    }
  }

  async function patchedFinalizeTournament() {
    if (!confirm("Finalize tournament and save everything?")) return;

    try {
      if (typeof window.autoFillSeriesWeekFromTournament === "function") window.autoFillSeriesWeekFromTournament();
      if (typeof window.saveSelectedSeriesWeekFromForm === "function") window.saveSelectedSeriesWeekFromForm();
      if (typeof window.saveWeeklySeriesToFirebase === "function") await window.saveWeeklySeriesToFirebase();
      if (typeof window.saveTournamentToFirebase === "function") await window.saveTournamentToFirebase();
      if (typeof window.archiveTournamentToFirebase === "function") await window.archiveTournamentToFirebase();
      if (typeof window.exportFullTournamentPdf === "function") window.exportFullTournamentPdf();
      if (typeof window.exportFullTournamentExcel === "function") window.exportFullTournamentExcel();
      if (typeof window.openTournamentEmailDraft === "function") window.openTournamentEmailDraft();
      alert("Tournament finalized successfully!");
    } catch (err) {
      console.error(err);
      alert("Error during finalize process.");
    }
  }

  async function install() {
    const ok = await waitForReady();
    if (!ok) return;

    window.loadWeeklySeriesFromFirebase = patchedLoadWeeklySeriesFromFirebase;

    if (typeof window.saveTournamentToFirebase === "function" && !window.__origSaveTournamentToFirebase) {
      window.__origSaveTournamentToFirebase = window.saveTournamentToFirebase;
      window.saveTournamentToFirebase = patchedSaveTournamentToFirebase;
    }

    window.finalizeTournament = patchedFinalizeTournament;

    const btn = document.getElementById("finalize-tournament-btn");
    if (btn && !btn.__v10Patched) {
      const clone = btn.cloneNode(true);
      btn.parentNode.replaceChild(clone, btn);
      clone.addEventListener("click", window.finalizeTournament);
      clone.__v10Patched = true;
    }

    const loadSeriesBtn = document.getElementById("firebase-load-series-btn");
    if (loadSeriesBtn && !loadSeriesBtn.__v10Patched) {
      const clone = loadSeriesBtn.cloneNode(true);
      loadSeriesBtn.parentNode.replaceChild(clone, loadSeriesBtn);
      clone.addEventListener("click", window.loadWeeklySeriesFromFirebase);
      clone.__v10Patched = true;
    }
  }

  install();
})();
