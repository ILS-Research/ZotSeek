/**
 * The add-on ID this copy of the plugin runs under.
 *
 * ILS: ZotSeekILS has its own ID. Builds stamped with upstream's ID
 * (zotseek@zotero.org) still exist while installs move over (see bootstrap.js),
 * so code asks for the ID the plugin was started with instead of hardcoding one.
 */
export const ILS_PLUGIN_ID = 'zotseek-ils@ils-forschung.de';

let current = ILS_PLUGIN_ID;

export function pluginID(): string {
  return current;
}

export function setPluginID(id: string | undefined): void {
  if (id) current = id;
}
