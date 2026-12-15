/**
 * ZotSeek - Semantic Search for Zotero - Bootstrap
 * Based on Zotero's official Make It Red example and BetterNotes plugin.
 */

var chromeHandle;
// Set once this copy has really started; a bridge or a copy blocked by
// upstream ZotSeek must not shut down the Zotero.ZotSeek of another copy.
var started = false;

// ILS: ZotSeekILS runs under its own add-on ID. Upstream ZotSeek, and the ILS
// builds up to 1.22.9.1, use OLD_ID. A build stamped with OLD_ID is a bridge:
// it installs the newest ILS_ID build listed on the portal and removes itself,
// so existing installs move over with their index and settings (both are keyed
// by the internal name "zotseek", not by the add-on ID).
const ILS_ID = "zotseek-ils@ils-forschung.de";
const OLD_ID = "zotseek@zotero.org";
const PORTAL_UPDATES = "https://zotero.ils.local/downloads/zotseek/updates.json";

function addonManager() {
  return ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs").AddonManager;
}

// Our own builds under OLD_ID carry "ZotSeekILS" (bridges) or "ILS-Fassung"
// (1.22.4.x - 1.22.9.1) in their name; anything else is upstream ZotSeek.
function isIlsBuild(addon) {
  return /ZotSeekILS|ILS-Fassung/.test(addon.name || "");
}

/** Bridge: make sure the ILS_ID build is installed and enabled. Throws if it cannot. */
async function handOverToIlsId() {
  const AM = addonManager();
  let target = await AM.getAddonByID(ILS_ID);
  if (!target) {
    const xhr = await Zotero.HTTP.request("GET", PORTAL_UPDATES, { responseType: "json", timeout: 30000 });
    const updates = xhr.response?.addons?.[ILS_ID]?.updates || [];
    let latest = null;
    for (const u of updates) {
      if (!latest || Services.vc.compare(u.version, latest.version) > 0) latest = u;
    }
    if (!latest) throw new Error("no " + ILS_ID + " build listed in " + PORTAL_UPDATES);
    Zotero.debug("[ZotSeekILS Bootstrap] Installing " + latest.update_link);
    const install = await AM.getInstallForURL(latest.update_link, { telemetryInfo: { source: "plugin" } });
    target = await install.install();
  }
  if (!target) throw new Error(ILS_ID + " was not installed");
  if (target.userDisabled) await target.enable();
  return target;
}

function install(data, reason) {}

async function startup({ id, version, resourceURI, rootURI }, reason) {
  Zotero.debug("[ZotSeek Bootstrap] Waiting for initialization...");
  await Zotero.initializationPromise;
  Zotero.debug("[ZotSeek Bootstrap] Zotero initialized");

  if (id === OLD_ID) {
    // Bridge build: hand over to the ILS_ID build. If that fails (offline,
    // portal unreachable), run as usual and try again at the next start.
    try {
      await handOverToIlsId();
      Zotero.debug("[ZotSeekILS Bootstrap] Handed over to " + ILS_ID + ", removing this bridge");
      const self = await addonManager().getAddonByID(OLD_ID);
      Services.tm.dispatchToMainThread(() => self.uninstall());
      return;
    } catch (e) {
      Zotero.debug("[ZotSeekILS Bootstrap] Hand-over to " + ILS_ID + " failed, starting as usual: " + e);
    }
  } else {
    // Upstream ZotSeek uses the same endpoints, globals, prefs and database:
    // never run both. Stay inactive and say why.
    const other = await addonManager().getAddonByID(OLD_ID);
    if (other && other.isActive && !isIlsBuild(other)) {
      Zotero.debug("[ZotSeekILS Bootstrap] Upstream ZotSeek is active, not starting");
      Zotero.uiReadyPromise.then(() => Services.prompt.alert(
        Zotero.getMainWindow(),
        "ZotSeekILS",
        "ZotSeekILS is not started because the original ZotSeek is active as well; both use the same " +
        "endpoints, settings and index. Disable one of the two in Tools > Plugins, then restart Zotero.\n\n" +
        "ZotSeekILS startet nicht, weil auch das originale ZotSeek aktiv ist; beide nutzen dieselben " +
        "Schnittstellen, Einstellungen und denselben Index. Deaktiviere eines der beiden unter " +
        "Werkzeuge > Plugins und starte Zotero neu."
      ));
      return;
    }
  }

  // Register chrome content and locale
  Zotero.debug("[ZotSeek Bootstrap] Registering chrome content...");
  var aomStartup = Components.classes[
    "@mozilla.org/addons/addon-manager-startup;1"
  ].getService(Components.interfaces.amIAddonManagerStartup);
  var manifestURI = Services.io.newURI(rootURI + "manifest.json");
  chromeHandle = aomStartup.registerChrome(manifestURI, [
    ["content", "zotseek", rootURI + "content/"],
    ["locale", "zotseek", "en-US", rootURI + "locale/en-US/"],
    ["locale", "zotseek", "zh-CN", rootURI + "locale/zh-CN/"],
  ]);
  Zotero.debug("[ZotSeek Bootstrap] Chrome content and locale registered");

  // Create context for the plugin script
  // _globalThis allows the script to access this context
  const ctx = {
    rootURI,
    Zotero,
    // Provide document for fake browser environment
    document: Zotero.getMainWindow()?.document,
  };
  ctx._globalThis = ctx;

  // Load the main script
  Zotero.debug("[ZotSeek Bootstrap] Loading main script...");
  try {
    // Firefox 153 (Zotero 11) refuses file: and jar:file: URLs here unless
    // allowUnsafeURL is passed; earlier versions ignore the option.
    Services.scriptloader.loadSubScriptWithOptions(
      `${rootURI}content/scripts/index.js`,
      { target: ctx, allowUnsafeURL: true }
    );
    Zotero.debug("[ZotSeek Bootstrap] Main script loaded");
  } catch (e) {
    Zotero.debug("[ZotSeek Bootstrap] ERROR loading script: " + e);
    Zotero.logError(e);
    return;
  }

  // The script attaches itself to Zotero.ZotSeek
  if (Zotero.ZotSeek) {
    Zotero.debug("[ZotSeek Bootstrap] Calling onStartup...");
    Zotero.ZotSeek.setInfo({ id, version, rootURI });
    await Zotero.ZotSeek.hooks.onStartup();
    started = true;
    Zotero.debug("[ZotSeek Bootstrap] Startup complete");
  } else {
    Zotero.debug("[ZotSeek Bootstrap] ERROR: Zotero.ZotSeek not found!");
  }
}

function onMainWindowLoad({ window: win }) {
  if (!started) return;
  Zotero.ZotSeek?.hooks.onMainWindowLoad(win);
}

function onMainWindowUnload({ window: win }) {
  if (!started) return;
  Zotero.ZotSeek?.hooks.onMainWindowUnload(win);
}

function shutdown({ id, version, resourceURI, rootURI }, reason) {
  if (reason === APP_SHUTDOWN) {
    return;
  }

  if (started) Zotero.ZotSeek?.hooks.onShutdown();
  started = false;

  if (chromeHandle) {
    chromeHandle.destruct();
    chromeHandle = null;
  }
}

/**
 * Uninstall cleanup - removes the ZotSeek database file
 * This ensures no orphaned data remains after plugin removal
 *
 * Only deletes on true uninstall (ADDON_UNINSTALL = 6), not on upgrade/reload
 */
async function uninstall(data, reason) {
  Zotero.debug("[ZotSeek Bootstrap] Uninstall called with reason: " + reason);

  // ADDON_UNINSTALL = 6, only delete database on true uninstall
  // Don't delete on ADDON_UPGRADE (7), ADDON_DOWNGRADE (8), or during dev reloads
  if (reason !== 6) {
    Zotero.debug("[ZotSeek Bootstrap] Skipping cleanup (not a true uninstall)");
    return;
  }

  // The database and prefs are shared with the other ID (our bridge or ILS
  // build, or upstream ZotSeek): keep them while that one is installed, or a
  // bridge removing itself would wipe the index it just handed over.
  try {
    const otherId = data.id === OLD_ID ? ILS_ID : OLD_ID;
    if (await addonManager().getAddonByID(otherId)) {
      Zotero.debug("[ZotSeekILS Bootstrap] " + otherId + " is installed, keeping database and settings");
      return;
    }
  } catch (e) {
    Zotero.debug("[ZotSeekILS Bootstrap] Could not check for " + "the other add-on ID, keeping data: " + e);
    return;
  }

  Zotero.debug("[ZotSeek Bootstrap] Performing uninstall cleanup...");

  try {
    // Delete the ZotSeek database file
    const dbPath = PathUtils.join(Zotero.DataDirectory.dir, "zotseek.sqlite");
    Zotero.debug("[ZotSeek Bootstrap] Deleting database: " + dbPath);

    // Try to detach database first if Zotero.DB is available
    if (Zotero.DB) {
      try {
        await Zotero.DB.queryAsync("DETACH DATABASE zotseek");
        Zotero.debug("[ZotSeek Bootstrap] Database detached");
      } catch (e) {
        // Database may not be attached, that's fine
        Zotero.debug("[ZotSeek Bootstrap] Database not attached (ok): " + e);
      }
    }

    // Delete the database file
    await IOUtils.remove(dbPath, { ignoreAbsent: true });
    Zotero.debug("[ZotSeek Bootstrap] Database file deleted");

    // Also delete any related files (journal, wal, shm)
    await IOUtils.remove(dbPath + "-journal", { ignoreAbsent: true });
    await IOUtils.remove(dbPath + "-wal", { ignoreAbsent: true });
    await IOUtils.remove(dbPath + "-shm", { ignoreAbsent: true });

    // Clear preferences
    const prefBranch = Services.prefs.getBranch("extensions.zotero.zotseek.");
    try {
      prefBranch.deleteBranch("");
      Zotero.debug("[ZotSeek Bootstrap] Preferences cleared");
    } catch (e) {
      Zotero.debug("[ZotSeek Bootstrap] Could not clear preferences: " + e);
    }

    Zotero.debug("[ZotSeek Bootstrap] Uninstall cleanup complete");
  } catch (e) {
    Zotero.debug("[ZotSeek Bootstrap] Uninstall error: " + e);
    Zotero.logError(e);
  }
}
