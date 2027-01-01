//! The application menu of macOS (MAC-3). Without it, copying and pasting with
//! the keyboard would not work there. Linux has no such menu.

use std::collections::HashMap;

use gitmamoru_core::error::AppError;
use tauri::menu::{Menu, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, Submenu, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Runtime};

/// Event sent when the user chooses an item. Payload: the command's id.
const EVENT_MENU_COMMAND: &str = "menu-command";

/// Commands of the window in the menu: id and shortcut.
const FILE: [(&str, &str); 4] =
    [("repo.open", "CmdOrCtrl+O"), ("repo.clone", ""), ("repo.init", ""), ("tab.close", "CmdOrCtrl+W")];

struct Builder<'a, R: Runtime> {
    app: &'a AppHandle<R>,
    labels: &'a HashMap<String, String>,
}

impl<R: Runtime> Builder<'_, R> {
    fn label(&self, key: &str) -> String {
        self.labels.get(key).cloned().unwrap_or_else(|| key.to_owned())
    }

    fn item(&self, id: &str, shortcut: &str) -> tauri::Result<tauri::menu::MenuItem<R>> {
        let item = MenuItemBuilder::with_id(id, self.label(id));
        if shortcut.is_empty() { item.build(self.app) } else { item.accelerator(shortcut).build(self.app) }
    }

    fn application(&self) -> tauri::Result<Submenu<R>> {
        let text = |key: &str| self.label(key);
        SubmenuBuilder::new(self.app, gitmamoru_core::app::APP_NAME)
            .item(&self.item("app.about", "")?)
            .separator()
            .item(&self.item("view.settings", "CmdOrCtrl+,")?)
            .separator()
            .item(&PredefinedMenuItem::services(self.app, Some(&text("services")))?)
            .separator()
            .item(&PredefinedMenuItem::hide(self.app, Some(&text("hide")))?)
            .item(&PredefinedMenuItem::hide_others(self.app, Some(&text("hideOthers")))?)
            .item(&PredefinedMenuItem::show_all(self.app, Some(&text("showAll")))?)
            .separator()
            .item(&PredefinedMenuItem::quit(self.app, Some(&text("quit")))?)
            .build()
    }

    fn file(&self) -> tauri::Result<Submenu<R>> {
        let mut menu = SubmenuBuilder::new(self.app, self.label("file"));
        for (id, shortcut) in FILE {
            if id == "tab.close" {
                menu = menu.separator();
            }
            menu = menu.item(&self.item(id, shortcut)?);
        }
        menu.build()
    }

    /// Undo and redo go to the window, which knows whether a text or a Git
    /// operation is meant; the rest is done by the system.
    fn edit(&self) -> tauri::Result<Submenu<R>> {
        let text = |key: &str| self.label(key);
        SubmenuBuilder::new(self.app, self.label("edit"))
            .item(&self.item("repo.undo", "CmdOrCtrl+Z")?)
            .item(&self.item("repo.redo", "CmdOrCtrl+Shift+Z")?)
            .separator()
            .item(&PredefinedMenuItem::cut(self.app, Some(&text("cut")))?)
            .item(&PredefinedMenuItem::copy(self.app, Some(&text("copy")))?)
            .item(&PredefinedMenuItem::paste(self.app, Some(&text("paste")))?)
            .item(&PredefinedMenuItem::select_all(self.app, Some(&text("selectAll")))?)
            .build()
    }

    fn window(&self) -> tauri::Result<Submenu<R>> {
        let text = |key: &str| self.label(key);
        SubmenuBuilder::new(self.app, self.label("window"))
            .item(&PredefinedMenuItem::minimize(self.app, Some(&text("minimize")))?)
            .item(&PredefinedMenuItem::maximize(self.app, Some(&text("zoom")))?)
            .item(&PredefinedMenuItem::fullscreen(self.app, Some(&text("fullscreen")))?)
            .build()
    }

    fn menu(&self) -> tauri::Result<Menu<R>> {
        MenuBuilder::new(self.app).items(&[&self.application()?, &self.file()?, &self.edit()?, &self.window()?]).build()
    }
}

/// Builds the menu in the language of the interface.
#[tauri::command]
pub async fn menu_set<R: Runtime>(app: AppHandle<R>, labels: HashMap<String, String>) -> Result<(), AppError> {
    if !cfg!(target_os = "macos") {
        return Ok(());
    }
    let failed = |e: tauri::Error| AppError::internal("The menu could not be made.").with_detail(e.to_string());
    let menu = Builder { app: &app, labels: &labels }.menu().map_err(failed)?;
    app.set_menu(menu).map_err(failed)?;
    Ok(())
}

/// The title bar of macOS follows the theme of the application, not of the system.
#[tauri::command]
pub async fn window_theme<R: Runtime>(window: tauri::WebviewWindow<R>, dark: bool) -> Result<(), AppError> {
    if cfg!(target_os = "macos") {
        let theme = if dark { tauri::Theme::Dark } else { tauri::Theme::Light };
        window
            .set_theme(Some(theme))
            .map_err(|e| AppError::internal("The theme could not be set.").with_detail(e.to_string()))?;
    }
    Ok(())
}

/// Scales the whole window (text, panels, menus) as the page zoom of a
/// browser does; `scale` 1 is 100 %.
#[tauri::command]
pub async fn window_zoom<R: Runtime>(window: tauri::WebviewWindow<R>, scale: f64) -> Result<(), AppError> {
    let scale = if scale.is_finite() { scale.clamp(0.5, 2.0) } else { 1.0 };
    window
        .set_zoom(scale)
        .map_err(|e| AppError::internal("The interface scale could not be set.").with_detail(e.to_string()))
}

/// Passes the chosen item on to the window.
pub fn chosen<R: Runtime>(app: &AppHandle<R>, event: &tauri::menu::MenuEvent) {
    let _ = app.emit(EVENT_MENU_COMMAND, event.id().as_ref());
}
