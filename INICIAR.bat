@echo off
setlocal
title JabCar - Sistema de Gestao de Frotas
cd /d "%~dp0"

cls
echo.
echo  ==========================================================
echo    JabCar - Sistema de Gestao de Frotas
echo  ==========================================================
echo.

rem ================= 1. Verificar o Node.js =================
where node >nul 2>nul
if errorlevel 1 goto semNode

for /f "delims=" %%v in ('node -v') do set VERSAO_NODE=%%v
echo    Node.js %VERSAO_NODE% encontrado.

rem ================= 2. Arquivo de configuracao =================
if exist "server\.env" goto temEnv

echo    Criando o arquivo server\.env ...
copy "server\.env.example" "server\.env" >nul
echo.
echo    ------------------------------------------------------
echo     ATENCAO
echo     Confira o usuario e a senha do MySQL no arquivo
echo     server\.env antes de continuar.
echo     O padrao e usuario "root" sem senha, que e o do XAMPP.
echo    ------------------------------------------------------
echo.
pause

:temEnv

rem ================= 3. Dependencias do servidor =================
if exist "server\node_modules\mysql2" goto servidorPronto
echo.
echo    [1/4] Instalando as bibliotecas do servidor...
echo          Na primeira vez isso leva alguns minutos.
echo.
call npm install --prefix server --no-audit --no-fund
if errorlevel 1 goto erroInstalacao
goto webCheck

:servidorPronto
echo    [1/4] Bibliotecas do servidor: OK

:webCheck

rem ================= 4. Dependencias da interface =================
if exist "web\node_modules\tailwindcss" goto webPronto
echo.
echo    [2/4] Instalando as bibliotecas da interface...
echo.
call npm install --prefix web --no-audit --no-fund
if errorlevel 1 goto erroInstalacao
goto banco

:webPronto
echo    [2/4] Bibliotecas da interface: OK

:banco

rem ================= 5. Banco de dados =================
echo.
echo    [3/4] Preparando o banco de dados MySQL...
echo.
call npm run migrar --prefix server
if errorlevel 1 goto erroBanco

if exist ".seed-executado" goto seedPronto
echo.
echo    Carregando os dados de demonstracao...
echo.
call npm run seed --prefix server
if errorlevel 1 goto erroBanco
echo ok> ".seed-executado"

:seedPronto

rem ================= 6. Iniciar =================
echo.
echo    [4/4] Iniciando o sistema...
echo.
echo  ==========================================================
echo     Interface web ....... http://localhost:5173
echo     API ................. http://localhost:3333
echo.
echo     Login ............... admin@jabcar.ufrr.br
echo     Senha ............... jabcar123
echo  ==========================================================
echo.
echo    Para encerrar, feche esta janela e a janela "JabCar API".
echo.

start "JabCar API" cmd /k "npm start --prefix server"
timeout /t 4 /nobreak >nul
call npm run dev --prefix web
goto fim


rem ================= Mensagens de erro =================

:semNode
echo.
echo  ==========================================================
echo   [ERRO] Node.js nao encontrado
echo  ==========================================================
echo.
echo   Baixe e instale o Node.js 20 LTS ou superior em:
echo   https://nodejs.org
echo.
echo   Depois FECHE esta janela e execute o INICIAR.bat de novo.
echo.
pause
exit /b 1

:erroBanco
echo.
echo  ==========================================================
echo   [ERRO] Nao foi possivel preparar o banco de dados
echo  ==========================================================
echo.
echo   Verifique, nesta ordem:
echo.
echo    1. O servidor MySQL esta rodando?
echo       No XAMPP: abra o painel e clique em Start na linha MySQL.
echo.
echo    2. O usuario e a senha em server\.env estao corretos?
echo       Abra o arquivo com o Bloco de Notas e confira as
echo       linhas DB_USER e DB_PASSWORD.
echo.
echo    3. Ainda com erro? Veja a secao "Solucao de problemas"
echo       no arquivo README.md.
echo.
pause
exit /b 1

:erroInstalacao
echo.
echo  ==========================================================
echo   [ERRO] Falha ao instalar as bibliotecas
echo  ==========================================================
echo.
echo   Causa mais comum: a pasta esta dentro do OneDrive e a
echo   sincronizacao corrompe os arquivos durante a instalacao.
echo.
echo   Solucoes:
echo.
echo    1. Pause a sincronizacao do OneDrive pelo icone da nuvem
echo       na barra de tarefas, apague as pastas
echo       server\node_modules e web\node_modules
echo       e execute o INICIAR.bat de novo; ou
echo.
echo    2. Mova a pasta JabCar para fora do OneDrive,
echo       por exemplo para C:\JabCar.
echo.
pause
exit /b 1

:fim
echo.
echo    Sistema encerrado.
pause
