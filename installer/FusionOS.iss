; FusionOS desktop installer — packages the self-contained API host (which also
; serves the built SPA from wwwroot/, see Program.cs's servesSpa block) as a
; single Windows installer. Run scripts\build-windows-installer.ps1 to publish
; the app and frontend first, then compile this script with ISCC.exe.

#define MyAppName "FusionOS"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "FusionOS"
#define MyAppURL "http://localhost:5000"
#define MyAppExeName "FusionOS.Api.Host.exe"

[Setup]
AppId={{8F2C6C7E-7E7A-4B7C-9E77-FUSIONOS0001}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
OutputDir=Output
OutputBaseFilename=FusionOS-Setup
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
WizardStyle=modern
UninstallDisplayIcon={app}\{#MyAppExeName}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "..\build\publish\api\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
Source: "launcher.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "stop-fusionos.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "install-service.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "uninstall-service.ps1"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\Start FusionOS"; Filename: "{app}\launcher.bat"; WorkingDir: "{app}"
Name: "{group}\Stop FusionOS"; Filename: "{app}\stop-fusionos.bat"; WorkingDir: "{app}"
Name: "{group}\Uninstall FusionOS"; Filename: "{uninstallexe}"
Name: "{autodesktop}\FusionOS"; Filename: "{app}\launcher.bat"; WorkingDir: "{app}"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional shortcuts:"

[Run]
; Registers FusionOS as a supervised Windows Service (auto-start on boot,
; auto-restart on crash - see install-service.ps1) unconditionally, so it's
; running before the "open in browser" step below regardless of whether the
; user leaves that postinstall checkbox ticked.
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\install-service.ps1"""; StatusMsg: "Registering FusionOS as a Windows Service..."; Flags: runhidden waituntilterminated
Filename: "{app}\launcher.bat"; Description: "Open FusionOS in your browser now"; Flags: nowait postinstall skipifsilent

[UninstallRun]
; Stops and unregisters the service before Inno Setup deletes the files below
; it, so uninstalling never leaves an orphaned service pointing at a deleted
; exe (which taskkill-ing the process alone, the previous approach, did not
; address - the service registration itself would have survived).
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\uninstall-service.ps1"""; Flags: runhidden skipifdoesntexist waituntilterminated

[Code]
var
  DbPage: TInputQueryWizardPage;

// Shells out to the already-installed FusionOS.Api.Host.exe's own
// --generate-signing-key mode (Program.cs), which uses
// System.Security.Cryptography.RandomNumberGenerator - a real cryptographically
// secure random source. This deliberately replaces an earlier version that used
// Pascal's Random(), which is not a CSPRNG and made every install's JWT signing
// key guessable in a way that would fail a security review immediately (found
// this session as part of the ISO 27001 gap analysis, see
// docs/compliance/iso27001/GAP_ANALYSIS.md A.8.24/A.8.28). Reusing the exe's own
// RNG instead of trying to call CryptGenRandom/BCryptGenRandom directly from
// Inno Setup's own Pascal-script FFI keeps this in one place (Program.cs) rather
// than two independent "generate a secure random string" implementations to keep
// in sync.
function GenerateSigningKey(): String;
var
  exePath, outputFile, cmdLine: String;
  resultCode: Integer;
  key: AnsiString;
begin
  exePath := ExpandConstant('{app}\{#MyAppExeName}');
  outputFile := ExpandConstant('{tmp}\fusionos-signing-key.txt');
  cmdLine := '/c ""' + exePath + '" --generate-signing-key > "' + outputFile + '""';

  if not Exec(ExpandConstant('{cmd}'), cmdLine, '', SW_HIDE, ewWaitUntilTerminated, resultCode) or (resultCode <> 0) then
  begin
    MsgBox('Failed to generate a secure JWT signing key (exit code ' + IntToStr(resultCode) + '). ' +
      'Setup cannot continue safely without one.', mbCriticalError, MB_OK);
    Result := '';
    Exit;
  end;

  LoadStringFromFile(outputFile, key);
  DeleteFile(outputFile);
  Result := Trim(String(key));

  if Length(Result) < 32 then
  begin
    MsgBox('The generated signing key looks too short (' + IntToStr(Length(Result)) +
      ' chars) - something went wrong. Setup cannot continue safely.', mbCriticalError, MB_OK);
    Result := '';
  end;
end;

procedure InitializeWizard;
begin
  DbPage := CreateInputQueryPage(wpSelectDir,
    'Database connection', 'Configure the PostgreSQL connection FusionOS will use',
    'FusionOS needs an existing PostgreSQL server. Enter its connection details below ' +
    '(the defaults match a local install with the standard fusionos/fusionos setup). ' +
    'You can change this later by editing appsettings.Production.json in the install folder.');
  DbPage.Add('Host:', False);
  DbPage.Add('Port:', False);
  DbPage.Add('Database name:', False);
  DbPage.Add('Username:', False);
  DbPage.Add('Password:', True);

  DbPage.Values[0] := 'localhost';
  DbPage.Values[1] := '5432';
  DbPage.Values[2] := 'fusionos';
  DbPage.Values[3] := 'fusionos';
  DbPage.Values[4] := 'fusionos';
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = DbPage.ID then
  begin
    if (DbPage.Values[0] = '') or (DbPage.Values[2] = '') or (DbPage.Values[3] = '') then
    begin
      MsgBox('Host, database name, and username are required.', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  connString, signingKey, json: String;
  settingsPath: String;
begin
  if CurStep = ssPostInstall then
  begin
    // "SSL Mode=Prefer" opportunistically upgrades to TLS when the target
    // Postgres server supports it, without hard-failing the install against
    // servers that don't (unlike "Require", which this deliberately avoids -
    // most on-prem customers point this at a local/LAN Postgres they may not
    // have configured TLS on at all, and a connection that refuses to work at
    // all is a worse outcome than one that's opportunistically encrypted).
    // Part of the ISO 27001 gap-analysis fix for A.8.20 (no TLS on any
    // checked-in database connection string) - see
    // docs/compliance/iso27001/GAP_ANALYSIS.md.
    connString := 'Host=' + DbPage.Values[0] + ';Port=' + DbPage.Values[1] +
      ';Database=' + DbPage.Values[2] + ';Username=' + DbPage.Values[3] +
      ';Password=' + DbPage.Values[4] + ';SSL Mode=Prefer';
    signingKey := GenerateSigningKey();
    if signingKey = '' then
    begin
      // GenerateSigningKey already showed a MsgBox explaining why - abort
      // rather than write a config file with an empty/missing signing key,
      // which would just surface as a much more confusing failure the next
      // time the app tries to start (Program.cs's own fail-fast check).
      Exit;
    end;

    json := '{' + #13#10 +
      '  "Deployment": { "AutoMigrate": true },' + #13#10 +
      '  "ConnectionStrings": { "Postgres": "' + connString + '" },' + #13#10 +
      '  "Jwt": { "Issuer": "fusionos", "Audience": "fusionos-clients", "SigningKey": "' + signingKey + '" }' + #13#10 +
      '}';

    settingsPath := ExpandConstant('{app}\appsettings.Production.json');
    SaveStringToFile(settingsPath, json, False);
  end;
end;
