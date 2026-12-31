// Rappel quotidien du défi : seulement dans l'application installée, et seulement si le joueur le demande.
import type { App } from './app';
const plugin = () => (globalThis as any).Capacitor?.isNativePlatform?.() ? (globalThis as any).Capacitor.Plugins?.LocalNotifications : undefined;
export const canRemind = () => !!plugin();
export async function remind(app: App, on: boolean) {
  const N = plugin(); if (!N) return;
  try {
    await N.cancel({ notifications: [{ id: 1 }] });
    if (on) { if ((await N.requestPermissions()).display !== 'granted') return; await N.schedule({ notifications: [{ id: 1, title: 'Energy Tycoon', body: 'Le défi du jour t\'attend.', schedule: { on: { hour: 18, minute: 0 }, allowWhileIdle: true } }] }); }
    app.prefs.remind = on; app.savePrefs();
  } catch { /* notifications refusées ou indisponibles */ }
}
export function setupReminder(app: App) { if (app.prefs.remind) void remind(app, true); }
