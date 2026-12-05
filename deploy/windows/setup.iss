; Inno Setup 6 스크립트 — 황소작목반 출하·정산 설치 파일(setup.exe)
; 만들기: build-release.cmd 로 release\ 를 만들고, release\jre(JRE 21)와 release\tools\hwangso-settle.exe(WinSW-x64.exe 이름 변경)를
;        release\tools\mariadb.msi(MariaDB 11.8 MSI)도 넣은 뒤 이 파일을 Inno Setup 으로 컴파일한다. 설치 PC 에 MariaDB 가 이미 있으면 MSI 설치는 건너뛴다.
; 주의: 개발 PC 에 설치해 보다가 발견한 문제(개발용 hwangso 계정과 이름 충돌 → 전용 계정 hwangso_app, 덮어 설치 때 기존 서비스 정지·제거)를 고쳤다. 사무실 PC 에서의 확인은 아직 필요하다.

#define AppName "황소작목반 출하·정산"
#define AppVer "1.7.1"

[Setup]
AppId={{7B1C2D55-5A0E-4C2B-9E55-1A2B3C4D5E6F}
AppName={#AppName}
AppVersion={#AppVer}
DefaultDirName={autopf}\HwangsoSettle
DefaultGroupName={#AppName}
OutputDir=.
OutputBaseFilename=HwangsoSettleSetup
PrivilegesRequired=admin
ArchitecturesInstallIn64BitMode=x64compatible
Compression=lzma2
SolidCompression=yes
DisableProgramGroupPage=yes
UninstallDisplayName={#AppName}
WizardStyle=modern
SetupIconFile=hwangso.ico
UninstallDisplayIcon={app}\hwangso.ico

[Languages]
Name: "korean"; MessagesFile: "compiler:Languages\Korean.isl"

[Dirs]
Name: "{app}\logs"

[Files]
Source: "release\app\hwangso-settle.jar"; DestDir: "{app}\app"; Flags: ignoreversion
Source: "release\jre\*"; DestDir: "{app}\jre"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "release\tools\hwangso-settle.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "release\tools\hwangso-settle.xml"; DestDir: "{app}"; Flags: ignoreversion
Source: "release\tools\init-db.sql"; DestDir: "{app}\tools"; Flags: ignoreversion
Source: "release\open-app.cmd"; DestDir: "{app}"; Flags: ignoreversion
Source: "release\open-app.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "hwangso.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "release\tools\mariadb.msi"; DestDir: "{tmp}"; Flags: deleteafterinstall skipifsourcedoesntexist

[Icons]
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\open-app.cmd"; IconFilename: "{app}\hwangso.ico"
Name: "{group}\{#AppName}"; Filename: "{app}\open-app.cmd"; IconFilename: "{app}\hwangso.ico"

[UninstallRun]
Filename: "{app}\hwangso-settle.exe"; Parameters: "stop"; Flags: runhidden; RunOnceId: "StopSvc"
Filename: "{app}\hwangso-settle.exe"; Parameters: "uninstall"; Flags: runhidden; RunOnceId: "RemoveSvc"

[Code]
var
  Page: TInputQueryWizardPage;
  AppDbPassword: string;
  { 설치 PC 에 이미 있는 MariaDB(11.x 어느 판이든) 정보 }
  DbDir, DbService, DbIni, DbPort: string;
  DbExisting: Boolean;

function ReplaceAll(const S, Key, Value: string): string;
begin
  Result := S;
  StringChangeEx(Result, Key, Value, True);
end;

{ Program Files 아래 MariaDB* 폴더 중 mariadb.exe 가 있는 가장 높은 판 }
function FindMariaDbDir: string;
var
  Roots: array[0..1] of string;
  R: Integer;
  Rec: TFindRec;
begin
  Result := '';
  Roots[0] := ExpandConstant('{commonpf64}');
  Roots[1] := ExpandConstant('{commonpf32}');
  for R := 0 to 1 do
    if FindFirst(Roots[R] + '\MariaDB*', Rec) then
      try
        repeat
          if (Rec.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0) and FileExists(Roots[R] + '\' + Rec.Name + '\bin\mariadb.exe') then
            if CompareText(Roots[R] + '\' + Rec.Name, Result) > 0 then Result := Roots[R] + '\' + Rec.Name;
        until not FindNext(Rec);
      finally
        FindClose(Rec);
      end;
end;

{ 서비스(MariaDB)의 실행 인자에서 설정 파일(my.ini) 위치를 읽는다. 없으면 설치 폴더의 data\my.ini }
function FindIni: string;
var
  Img: string;
  P, Q: Integer;
begin
  Result := DbDir + '\data\my.ini';
  if RegQueryStringValue(HKLM, 'SYSTEM\CurrentControlSet\Services\' + DbService, 'ImagePath', Img) then begin
    P := Pos('--defaults-file=', Img);
    if P > 0 then begin
      Img := Copy(Img, P + Length('--defaults-file='), MaxInt);
      if (Length(Img) > 0) and (Img[1] = '"') then begin
        Delete(Img, 1, 1);
        Q := Pos('"', Img);
        if Q > 0 then Img := Copy(Img, 1, Q - 1);
      end else begin
        Q := Pos(' ', Img);
        if Q > 0 then Img := Copy(Img, 1, Q - 1);
      end;
      if FileExists(Img) then Result := Img;
    end;
  end;
end;

procedure DetectMariaDb;
begin
  DbDir := FindMariaDbDir;
  DbExisting := DbDir <> '';
  DbService := '';
  if RegKeyExists(HKLM, 'SYSTEM\CurrentControlSet\Services\MariaDB') then DbService := 'MariaDB';
  DbIni := '';
  DbPort := '3306';
  if DbExisting then begin
    DbIni := FindIni;
    if FileExists(DbIni) then DbPort := GetIniString('mysqld', 'port', '3306', DbIni);
  end;
end;

{ 프로그램 전용 DB 비밀번호: Windows 의 암호학적 난수(RNGCryptoServiceProvider)로 24자를 만든다 }
function RandomPassword: string;
var
  Tmp: string;
  PwText: AnsiString;
  Code: Integer;
begin
  Tmp := ExpandConstant('{tmp}\pw.txt');
  Exec(ExpandConstant('{cmd}'), '/C powershell -NoProfile -Command "$b=New-Object byte[] 24; (New-Object Security.Cryptography.RNGCryptoServiceProvider).GetBytes($b); ([Convert]::ToBase64String($b) -replace ''[^A-Za-z0-9]'','''').Substring(0,24)" > "' + Tmp + '"',
    '', SW_HIDE, ewWaitUntilTerminated, Code);
  if (Code <> 0) or not LoadStringFromFile(Tmp, PwText) then RaiseException('비밀번호를 만들지 못했습니다');
  DeleteFile(Tmp);
  Result := Trim(PwText);
  if Length(Result) < 20 then RaiseException('비밀번호를 만들지 못했습니다');
end;

procedure InitializeWizard;
begin
  DetectMariaDb;
  Page := CreateInputQueryPage(wpSelectDir, '백업과 데이터베이스', '자료를 지키기 위한 설정입니다.',
    '백업 폴더는 USB·외장 하드·클라우드 동기화 폴더를 권장합니다(나중에 프로그램의 관리 화면에서 바꿀 수 있습니다).');
  Page.Add('백업 폴더:', False);
  if DbExisting then
    Page.Add('이미 설치된 MariaDB(' + DbDir + ', 포트 ' + DbPort + ')의 관리자(root) 비밀번호:', True)
  else
    Page.Add('MariaDB 관리자(root) 비밀번호(새로 설치하면 이 값으로 정해집니다, 8자 이상):', True);
  Page.Values[0] := 'D:\hwangso-backup';
end;

function HasBadChar(const S: string): Boolean;
begin
  Result := (Pos('"', S) > 0) or (Pos('%', S) > 0) or (Pos('&', S) > 0) or (Pos('^', S) > 0) or (Pos('<', S) > 0) or (Pos('>', S) > 0) or (Pos('|', S) > 0);
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Code: Integer;
begin
  Result := True;
  if CurPageID <> Page.ID then Exit;
  if Trim(Page.Values[0]) = '' then begin
    MsgBox('백업 폴더를 입력해 주세요.', mbError, MB_OK);
    Result := False;
  end else if (not DbExisting) and (Length(Page.Values[1]) < 8) then begin
    MsgBox('MariaDB root 비밀번호는 8자 이상으로 정해 주세요.', mbError, MB_OK);
    Result := False;
  end else if Page.Values[1] = '' then begin
    MsgBox('MariaDB root 비밀번호를 입력해 주세요.', mbError, MB_OK);
    Result := False;
  end else if HasBadChar(Page.Values[1]) then begin
    MsgBox('root 비밀번호에 " % & ^ < > | 문자가 들어 있으면 설치 명령에서 깨집니다. 비밀번호를 영문자·숫자·일부 기호(! @ # _ - .)로 바꾼 뒤 다시 시도해 주세요.', mbError, MB_OK);
    Result := False;
  end else if DbExisting then begin
    { 이미 있는 MariaDB 는 설치를 시작하기 전에 root 비밀번호가 맞는지 확인한다 }
    if not Exec(ExpandConstant('{cmd}'), '/C ""' + DbDir + '\bin\mariadb.exe" -h 127.0.0.1 -P ' + DbPort + ' -u root -p"' + Page.Values[1] + '" -e "SELECT 1" > nul 2>&1"',
         '', SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then begin
      MsgBox('MariaDB 에 root 로 접속하지 못했습니다. 비밀번호가 맞는지, MariaDB 서비스가 켜져 있는지(포트 ' + DbPort + ') 확인해 주세요.', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

function IsAscii(const S: AnsiString): Boolean;
var
  I: Integer;
begin
  Result := True;
  for I := 1 to Length(S) do
    if Ord(S[I]) > 127 then begin Result := False; Exit; end;
end;

{ cmd 로 실행하고 출력(오류 포함)을 로그 파일에 남긴다. 실패하면 로그 내용을 메시지에 붙인다. 로그에는 비밀번호가 나오지 않는다 }
procedure RunLogged(const CmdLine, Msg: string);
var
  Log: string;
  Text: AnsiString;
  Code: Integer;
begin
  Log := ExpandConstant('{app}\logs\install-step.log');
  if not Exec(ExpandConstant('{cmd}'), '/C "' + CmdLine + ' > "' + Log + '" 2>&1"', '', SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then begin
    if not LoadStringFromFile(Log, Text) then Text := '';
    RaiseException(Msg + ' (코드 ' + IntToStr(Code) + ')' + #13#10 + Copy(Trim(Text), 1, 600) + #13#10 + '자세한 내용: ' + Log);
  end;
end;

procedure RunOrFail(const File_, Params, Msg: string);
var
  Code: Integer;
begin
  if not Exec(File_, Params, '', SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then
    RaiseException(Msg + ' (코드 ' + IntToStr(Code) + ')');
end;

{ 덮어 설치(업그레이드): 이미 등록된 서비스를 먼저 멈추고 제거해야 파일(jar)을 바꾸고 서비스를 다시 등록할 수 있다.
  서비스가 시작 중에 멈춰 있거나 계속 다시 시작하는 상태여도 정지 요청으로 정리된다. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Exe: string;
  Code: Integer;
begin
  Result := '';
  Exe := ExpandConstant('{app}\hwangso-settle.exe');
  if FileExists(Exe) then begin
    Exec(Exe, 'stop', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Exec(Exe, 'uninstall', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Sleep(3000);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Xml, Sql, IniText: AnsiString;
  XmlText: string;
  XmlLines: array of string;
  Client, Depend: string;
  Code: Integer;
begin
  if CurStep <> ssPostInstall then Exit;
  AppDbPassword := RandomPassword;

  { 1) MariaDB 가 없는 PC 에서만, 같이 들어 있는 설치 파일(MSI)로 조용히 설치(서비스 이름 MariaDB, UTF-8) }
  if (not DbExisting) and FileExists(ExpandConstant('{tmp}\mariadb.msi')) then begin
    if not Exec('msiexec.exe', '/i "' + ExpandConstant('{tmp}\mariadb.msi') + '" SERVICENAME=MariaDB UTF8=1 PORT=3306 PASSWORD="' + Page.Values[1] + '" /qn /norestart /L*v "' + ExpandConstant('{app}\logs\mariadb-install.log') + '"', '', SW_HIDE, ewWaitUntilTerminated, Code)
       or ((Code <> 0) and (Code <> 3010)) then
      RaiseException('MariaDB 설치에 실패했습니다(코드 ' + IntToStr(Code) + '). 로그: ' + ExpandConstant('{app}\logs\mariadb-install.log'));
    DetectMariaDb;
  end;
  if DbDir = '' then RaiseException('MariaDB 를 찾을 수 없습니다. MariaDB 를 먼저 설치한 뒤 다시 실행해 주세요.');
  Client := DbDir + '\bin\mariadb.exe';

  { 2) 이 PC 에서만 접속되도록 bind-address 가 없으면 my.ini 에 추가(이미 있는 DB 는 다시 시작하므로 먼저 확인) }
  if (DbIni <> '') and FileExists(DbIni) and LoadStringFromFile(DbIni, IniText) and IsAscii(IniText) then
    if Pos('bind-address', IniText) = 0 then begin
      if (not DbExisting) or (SuppressibleMsgBox('이 PC 밖에서 데이터베이스에 접속하지 못하도록 MariaDB 설정(' + DbIni + ')에 bind-address=127.0.0.1 을 추가하고 MariaDB 를 다시 시작합니다.' + #13#10 +
           '이 MariaDB 를 다른 PC 에서 쓰고 있다면 "아니요"를 누르세요. 계속할까요?', mbConfirmation, MB_YESNO, IDYES) = IDYES) then begin
        IniText := ReplaceAll(IniText, '[mysqld]', '[mysqld]' + #13#10 + 'bind-address=127.0.0.1');
        SaveStringToFile(DbIni, IniText, False);
        if DbService <> '' then
          Exec(ExpandConstant('{cmd}'), '/C net stop ' + DbService + ' & net start ' + DbService, '', SW_HIDE, ewWaitUntilTerminated, Code);
      end;
    end;

  { 3) 데이터베이스·전용 계정 만들기(init-db.sql 의 자리표시자를 바꿔서 실행). 이미 있으면 비밀번호만 새로 정한다 }
  if not LoadStringFromFile(ExpandConstant('{app}\tools\init-db.sql'), Sql) then RaiseException('init-db.sql 을 읽을 수 없습니다');
  Sql := ReplaceAll(Sql, '@APP_DB_PASSWORD@', AppDbPassword);
  SaveStringToFile(ExpandConstant('{tmp}\init-db.sql'), Sql, False);
  RunLogged('"' + Client + '" -h 127.0.0.1 -P ' + DbPort + ' -u root -p"' + Page.Values[1] + '" --default-character-set=utf8mb4 < "' + ExpandConstant('{tmp}\init-db.sql') + '"', '데이터베이스 준비에 실패했습니다');
  DeleteFile(ExpandConstant('{tmp}\init-db.sql'));

  { 4) 서비스 설정(WinSW)에 비밀번호·백업 폴더·DB 주소를 넣고 서비스로 등록·시작 }
  if not LoadStringFromFile(ExpandConstant('{app}\hwangso-settle.xml'), Xml) then RaiseException('서비스 설정을 읽을 수 없습니다');
  Xml := ReplaceAll(Xml, '@DB_PASSWORD@', AppDbPassword);
  Xml := ReplaceAll(Xml, '@DB_PORT@', DbPort);
  if DbService <> '' then Depend := '<depend>' + DbService + '</depend>' else Depend := '';
  Xml := ReplaceAll(Xml, '<depend>@DB_SERVICE@</depend>', Depend);
  { 백업 폴더 경로에 한글이 있어도 깨지지 않게 UTF-8(BOM 없음)로 저장 }
  XmlText := Xml;
  XmlText := ReplaceAll(XmlText, '@BACKUP_DIR@', Trim(Page.Values[0]));
  SetArrayLength(XmlLines, 1);
  XmlLines[0] := XmlText;
  SaveStringsToUTF8FileWithoutBOM(ExpandConstant('{app}\hwangso-settle.xml'), XmlLines, False);
  RunOrFail(ExpandConstant('{app}\hwangso-settle.exe'), 'install', '서비스 등록에 실패했습니다');
  RunOrFail(ExpandConstant('{app}\hwangso-settle.exe'), 'start', '서비스 시작에 실패했습니다');
end;
