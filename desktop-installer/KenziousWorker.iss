; Kenzious V2 Worker — All-in-One Windows Installer (Bundled Node v24 + Chromium 159 + System Tray + Extension)
; 100% isolated from PinkAgc (%LOCALAPPDATA%\Programs\KenziousV2Worker & %LOCALAPPDATA%\KenziousV2)

#define MyAppName "Kenzious V2 Worker"
#define MyAppVersion "2.8.2"
#define MyAppPublisher "Kenzious V2"
#define MyAppURL "https://v2.kenzious.com/"
#define MyAppExeName "Kenzious-Worker.exe"

[Setup]
AppId={{9E5F4D81-7A21-4C9B-8B15-31E8F49C2B10}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
DefaultDirName={localappdata}\Programs\KenziousV2Worker
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=dist
OutputBaseFilename=Kenzious-Worker-Setup
SetupIconFile=stage\app.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
Compression=lzma2/fast
SolidCompression=no
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=force
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Tao bieu tuong Kenzious V2 Worker ngoai Desktop"; GroupDescription: "Tuy chon cai dat:"
Name: "autostart"; Description: "Tu dong chay ngam khay he thong khi khoi dong Windows"; GroupDescription: "Tuy chon cai dat:"

[Files]
Source: "stage\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\app.ico"
Name: "{group}\Mo Web Kenzious V2"; Filename: "{#MyAppURL}"
Name: "{group}\Go cai dat {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\app.ico"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "KenziousV2Worker"; ValueData: """{app}\{#MyAppExeName}"" --silent"; Flags: uninsdeletevalue; Tasks: autostart

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Chay ngam Kenzious V2 Worker ngay (khay he thong, khong cua so den)"; Flags: nowait postinstall skipifsilent
Filename: "{#MyAppURL}"; Description: "Mo trinh duyet vao https://v2.kenzious.com"; Flags: shellexec nowait postinstall skipifsilent unchecked
