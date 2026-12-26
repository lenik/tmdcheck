panel_gtk = dependency('gtk+-3.0', required: get_option('panel'))
panel_dl = meson.get_compiler('c').find_library('dl', required: false)

if panel_gtk.found()
  tmdcheck_panel = executable(
    'tmdcheck-panel',
    'tmdcheck-panel.c',
    dependencies: [panel_gtk, panel_dl],
    c_args: [
      '-DTMDCHECK_LOCALEDIR="' + localedir + '"',
      '-Wno-deprecated-declarations',
    ],
    install: true,
    install_dir: bindir,
  )

  mate_applet = configure_file(
    input: 'net.bodz.tmdcheck.TmdcheckAppletFactory.mate-panel-applet.in',
    output: 'net.bodz.tmdcheck.TmdcheckAppletFactory.mate-panel-applet',
    configuration: configuration_data({'bindir': bindir}),
  )
  install_data(mate_applet, install_dir: datadir / 'mate-panel' / 'applets')

  mate_service = configure_file(
    input: 'org.mate.panel.applet.TmdcheckAppletFactory.service.in',
    output: 'org.mate.panel.applet.TmdcheckAppletFactory.service',
    configuration: configuration_data({'bindir': bindir}),
  )
  install_data(mate_service, install_dir: datadir / 'dbus-1' / 'services')
endif
