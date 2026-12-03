use crate::models::Settings;

pub const MAX_DELAY: u32 = 86400;
pub const ACTIVATE_MESSAGE: u32 = 0x8051;

#[derive(Clone, Copy)]
pub enum Launch {
    Manual,
    Login { silent: bool },
    Cancelled,
}

#[cfg(target_os = "windows")]
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(target_os = "windows")]
const VALUE_NAME: &str = "LightTodo";

#[cfg(target_os = "windows")]
pub fn registration() -> Result<Option<String>, String> {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};

    let result = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(RUN_KEY)
        .and_then(|key| key.get_value(VALUE_NAME));
    match result {
        Ok(command) => Ok(Some(command)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

#[cfg(not(target_os = "windows"))]
pub fn registration() -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(target_os = "windows")]
pub fn write_registration(command: Option<&str>) -> Result<(), String> {
    use winreg::{enums::{HKEY_CURRENT_USER, KEY_SET_VALUE}, RegKey};

    let user = RegKey::predef(HKEY_CURRENT_USER);
    let result = if let Some(command) = command {
        user.create_subkey(RUN_KEY)
            .and_then(|(key, _)| key.set_value(VALUE_NAME, &command))
    } else {
        match user.open_subkey_with_flags(RUN_KEY, KEY_SET_VALUE)
            .and_then(|key| key.delete_value(VALUE_NAME))
        {
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
            result => result,
        }
    };
    result.map_err(|err| err.to_string())
}

#[cfg(not(target_os = "windows"))]
pub fn write_registration(_: Option<&str>) -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "windows")]
fn command(delay: u32, silent: bool) -> Result<String, String> {
    let path = std::env::current_exe().map_err(|err| err.to_string())?;
    let suffix = if silent { " --silent" } else { "" };
    let command = format!("\"{}\" --login-start {delay}{suffix}", path.display());
    if command.encode_utf16().count() > 260 {
        return Err("程序路径过长，无法注册开机自启。".into());
    }
    Ok(command)
}

pub fn sync(settings: &Settings) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let wanted = settings.auto_launch.then(|| command(settings.startup_delay, settings.silent_start)).transpose()?;
        if registration()? != wanted {
            write_registration(wanted.as_deref())?;
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = settings;
    Ok(())
}

pub fn wait_for_login() -> Launch {
    #[cfg(target_os = "windows")]
    {
        let args: Vec<_> = std::env::args_os().skip(1).collect();
        if args.first().is_some_and(|arg| arg == "--login-start") {
            let Some(delay) = args.get(1).and_then(|arg| arg.to_str())
                .and_then(|arg| arg.parse::<u32>().ok()).filter(|delay| *delay <= MAX_DELAY) else {
                return Launch::Cancelled;
            };
            let silent = match args.as_slice() {
                [_, _] => false,
                [_, _, flag] if flag == "--silent" => true,
                _ => return Launch::Cancelled,
            };
            let Ok(expected) = command(delay, silent) else { return Launch::Cancelled; };
            let matches = || registration().ok().flatten()
                .is_some_and(|current| current.eq_ignore_ascii_case(&expected));
            for elapsed in 0..=delay {
                if !matches() { return Launch::Cancelled; }
                if elapsed == delay { return Launch::Login { silent }; }
                std::thread::sleep(std::time::Duration::from_secs(1));
            }
            return Launch::Cancelled;
        }
    }
    Launch::Manual
}

#[cfg(target_os = "windows")]
pub fn activate_existing() {
    use windows::{core::w, Win32::Foundation::{LPARAM, WPARAM},
        Win32::UI::WindowsAndMessaging::{FindWindowW, SendMessageTimeoutW, SMTO_ABORTIFHUNG}};
    for _ in 0..20 {
        if let Ok(hwnd) = unsafe { FindWindowW(None, w!("LightTodo")) } {
            let mut handled = 0;
            unsafe {
                let _ = SendMessageTimeoutW(hwnd, ACTIVATE_MESSAGE, WPARAM(0), LPARAM(0),
                    SMTO_ABORTIFHUNG, 75, Some(&mut handled));
            }
            if handled == 1 {
                return;
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
}
