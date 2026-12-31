//! A tear-off carries a point in physical desktop pixels, not a cursor sample
//! taken after the save dialog or a scale-dependent browser screen coordinate.
const PREFIX: &str = "--tab-drop=";

pub fn argument([x, y]: [i32; 2]) -> String {
    format!("{PREFIX}{x},{y}")
}

pub fn point(args: &[String]) -> Option<[i32; 2]> {
    if !crate::instantie::is_nieuwe_instantie(args) {
        return None;
    }
    let value = args.iter().skip(1).find_map(|s| s.strip_prefix(PREFIX))?;
    let (x, y) = value.split_once(',')?;
    Some([x.parse().ok()?, y.parse().ok()?])
}

// Keep the pointer near the left end of the title bar. At an edge, prefer
// keeping the window inside the work area (which excludes the taskbar).
fn origin(drop: i32, start: i32, extent: u32, size: u32, inset: i32) -> i32 {
    let last = start.saturating_add_unsigned(extent.saturating_sub(size));
    drop.saturating_sub(inset).clamp(start, last)
}

#[cfg(desktop)]
pub fn place(window: &tauri::WebviewWindow, [x, y]: [i32; 2]) -> tauri::Result<()> {
    let Some(monitor) = window.monitor_from_point(x.into(), y.into())? else {
        return Ok(()); // The display may have been disconnected.
    };
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    let size = window
        .outer_size()?
        .to_logical::<f64>(window.scale_factor()?)
        .to_physical::<u32>(scale);
    let left = origin(
        x,
        area.position.x,
        area.size.width,
        size.width,
        (80.0 * scale).round() as i32,
    );
    let top = origin(
        y,
        area.position.y,
        area.size.height,
        size.height,
        (16.0 * scale).round() as i32,
    );
    window.set_position(tauri::PhysicalPosition::new(left, top))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_detached_window_receives_the_drop() {
        let mut args = vec!["app".into(), "drawing.pdf".into(), argument([-120, 450])];
        assert_eq!(point(&args), None);
        args.insert(1, "--new-instance".into());
        assert_eq!(point(&args), Some([-120, 450]));
        args.pop();
        assert_eq!(point(&args), None);
        for bad in [
            "--tab-drop=1",
            "--tab-drop=1,2,3",
            "--tab-drop=9999999999,3",
        ] {
            args.push(bad.into());
            assert_eq!(point(&args), None);
            args.pop();
        }
    }

    #[test]
    fn monitor_to_the_left_at_150_percent() {
        assert_eq!(origin(-2100, -2560, 2560, 1800, 120), -2220);
        assert_eq!(origin(-1, -2560, 2560, 1800, 120), -1800);
        assert_eq!(origin(-2559, -2560, 2560, 1800, 120), -2560);
    }

    #[test]
    fn title_stays_reachable_above_primary_and_on_small_work_areas() {
        assert_eq!(origin(-1070, -1040, 1040, 800, 16), -1040);
        assert_eq!(origin(-1, -1040, 1040, 800, 16), -800);
        assert_eq!(origin(760, 40, 728, 1200, 24), 40);
    }
}
