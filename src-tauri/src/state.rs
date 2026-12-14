use std::sync::{Mutex, MutexGuard};

use gitmamoru_core::error::AppError;
use gitmamoru_core::store::Store;

/// State shared by all command handlers.
pub struct AppState {
    /// The application database, or the reason it could not be opened. The
    /// window still starts in that case so the failure is shown to the user.
    store: Result<Mutex<Store>, AppError>,
}

impl AppState {
    pub fn new(store: Result<Store, AppError>) -> Self {
        Self {
            store: store.map(Mutex::new),
        }
    }

    pub fn store(&self) -> Result<MutexGuard<'_, Store>, AppError> {
        match &self.store {
            Ok(store) => store
                .lock()
                .map_err(|_| AppError::internal("The application database is unavailable.")),
            Err(err) => Err(err.clone()),
        }
    }
}
