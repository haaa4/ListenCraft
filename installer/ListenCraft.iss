; 听匠 ListenCraft 安装包脚本（Inno Setup 6.3+）
; 用法：tools\build-installer.ps1   或
;       "D:\Inno Setup 6\ISCC.exe" installer\ListenCraft.iss

#define AppName        "听匠"
#define AppNameEn      "ListenCraft"
#define AppVersion     "1.0.0"
#define AppPublisher   "haaa4"
#define AppURL         "https://github.com/"
#define ExeName        "听匠.exe"
#define SrcExe         "..\听匠.exe"

[Setup]
AppId={{8E2A6C74-9B31-4F6D-9A5E-3C41D7B26E10}
AppName={#AppName} {#AppNameEn}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppNameEn} {#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppURL}
AppSupportURL={#AppURL}
AppUpdatesURL={#AppURL}
VersionInfoVersion={#AppVersion}
VersionInfoProductName={#AppName} {#AppNameEn}
VersionInfoCompany={#AppPublisher}
VersionInfoDescription={#AppName} {#AppNameEn} 安装程序
VersionInfoCopyright=Copyright (C) 2025 haaa4 · GPL-3.0

DefaultDirName={autopf}\{#AppNameEn}
DefaultGroupName={#AppName} {#AppNameEn}
DisableProgramGroupPage=yes
AllowNoIcons=yes
LicenseFile=..\LICENSE
OutputDir=..\dist\installer
OutputBaseFilename={#AppNameEn}-{#AppVersion}-setup
SetupIconFile=..\build\app.ico
UninstallDisplayIcon={app}\{#ExeName}
UninstallDisplayName={#AppName} {#AppNameEn}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=no
RestartApplications=no
MinVersion=10.0.10240

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Languages\Chinese.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
chinesesimplified.CreateDesktopIcon=创建桌面快捷方式
chinesesimplified.LaunchApp=立即运行 {#AppName}
chinesesimplified.AppRunning=听匠正在运行，请先关闭它的窗口，再继续安装或卸载。
chinesesimplified.PurgeData=是否同时删除本机数据？%n%n包括：项目库、语音缓存、上传的音频素材、设置和日志。%n位置：%1%n%n选「是」会一并删除（不可恢复）；选「否」保留数据，重装后可以接着用。
chinesesimplified.PurgeTitle=卸载选项
english.CreateDesktopIcon=Create a desktop shortcut
english.LaunchApp=Launch {#AppName}
english.AppRunning=ListenCraft is running. Please close its window and try again.
english.PurgeData=Also delete local data?%n%nThis includes your project library, speech cache, uploaded audio, settings and logs.%nLocation: %1%n%nChoose Yes to delete them permanently, or No to keep them for a future reinstall.
english.PurgeTitle=Uninstall options

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: {#SrcExe}; DestDir: "{app}"; DestName: "{#ExeName}"; Flags: ignoreversion
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\README.md"; DestDir: "{app}"; DestName: "README.md"; Flags: ignoreversion
Source: "..\文稿输入规则.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#AppName} {#AppNameEn}"; Filename: "{app}\{#ExeName}"
Name: "{group}\{cm:UninstallProgram,{#AppName} {#AppNameEn}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName} {#AppNameEn}"; Filename: "{app}\{#ExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#ExeName}"; Description: "{cm:LaunchApp}"; Flags: nowait postinstall skipifsilent

[Code]
// 用 PowerShell 判断进程是否存在（避免 tasklist 的中文编码问题）
function AppIsRunning(): Boolean;
var
  ResultCode: Integer;
begin
  Result := False;
  if Exec('powershell.exe',
          '-NoProfile -NonInteractive -Command "if (Get-Process -Name ''{#AppName}'' -ErrorAction SilentlyContinue) { exit 9 }"',
          '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
    Result := (ResultCode = 9);
end;

function InitializeSetup(): Boolean;
begin
  Result := True;
  if AppIsRunning() then
  begin
    MsgBox(CustomMessage('AppRunning'), mbInformation, MB_OK);
    Result := False;
  end;
end;

function InitializeUninstall(): Boolean;
begin
  Result := True;
  if AppIsRunning() then
  begin
    MsgBox(CustomMessage('AppRunning'), mbInformation, MB_OK);
    Result := False;
  end;
end;

// 卸载完成后询问是否删除用户数据（默认「否」）
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    DataDir := ExpandConstant('{localappdata}\{#AppNameEn}');
    if DirExists(DataDir) then
    begin
      if MsgBox(FmtMessage(CustomMessage('PurgeData'), [DataDir]),
                mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
        DelTree(DataDir, True, True, True);
    end;
  end;
end;
