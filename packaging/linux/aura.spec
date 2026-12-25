# Keep the prebuilt runtime intact, including its native libraries.
%global __os_install_post %{nil}
%global _build_id_links none
%global _binary_payload w3.zstdio
Name: aura-ide
Version: %{aura_version}
Release: 1
Summary: Scientific IDE for local research
License: MIT
URL: https://github.com/vzbrodov/aura
ExclusiveArch: x86_64
AutoReqProv: no
Requires: python3 >= 3.12, gtk3, nss, alsa-lib, mesa-libgbm, libXScrnSaver, libXtst, libnotify, libsecret, xdg-utils

%description
Run code in your project folder and compare results from Python or Julia.
Install Julia separately to run Julia scripts.

%install
mkdir -p "%{buildroot}"
cp -al "%{aura_root}/." "%{buildroot}/"

%files
%defattr(-,root,root,-)
/opt/aura
/usr/bin/aura
/usr/bin/aura-run
/usr/share/applications/aura.desktop
/usr/share/icons/hicolor/512x512/apps/aura.png
