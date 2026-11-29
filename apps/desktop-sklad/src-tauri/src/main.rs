// Windows release build'da qo'shimcha konsol oynasi ochilmasin.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    clary_sklad_desktop_lib::run()
}
