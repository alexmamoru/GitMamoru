use std::sync::{Mutex, MutexGuard};

use gitmamoru_core::error::AppError;
use gitmamoru_core::store::Store;

/// State shared by all command handlers.
pub struct AppState {
    store: Mutex<Store>,
}

impl AppState {
    pub fn new(store: Store) -> Self {
        Self {
            store: Mutex::new(store),
        }
    }

    pub fn store(&self) -> Result<MutexGuard<'_, Store>, AppError> {
        self.store
            .lock()
            .map_err(|_| AppError::internal("The application database is unavailable."))
    }
}
