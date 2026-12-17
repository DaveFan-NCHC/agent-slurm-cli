# Nano4：從連線確認到 policy 的設定範例

本範例使用 `nano4.nchc.org.tw:22` 執行 Slurm 指令，並使用`nano4.nchc.org.tw:2222` 建立獨立的 SFTP 傳輸連線。實際端點、登入方式與可用路徑以國網中心提供給帳號的資訊為準。

## 1. 在 Agent 環境安裝 CLI 與 skill

呼叫Agent，執行以下指令
```md
替我在環境中安裝 `npm install -g @ckghost-8569/slurm-agent@latest`
並安裝該專案下的skill，路徑為`agent-slurm-cli/skills/agent-slurm-cli`
完成後，請確認 `slurm-agent --version`
```

## 2. 建立並載入 `nano4.env`

將同目錄的 [`nano4.env.example`](nano4.env.example) 複製為 `nano4.env`，放到 Agent 可存取的路徑下。
接著取得nano4節點指紋。在任意可通Nano4的機器上，執行以下指令
```
ssh-keyscan -p 22 -t ed25519 nano4.nchc.org.tw 2>/dev/null | ssh-keygen -lf - -E sha256 | awk '{print "SLURM_SSH_HOST_FINGERPRINT=" $2}'
ssh-keyscan -p 2222 -t ed25519 nano4.nchc.org.tw 2>/dev/null | ssh-keygen -lf - -E sha256 | awk '{print  "SLURM_SFTP_HOST_FINGERPRINT=" $2}'
```
預期輸出如下
```
SLURM_SSH_HOST_FINGERPRINT=SHA256:******
SLURM_SFTP_HOST_FINGERPRINT=SHA256:******
```
先透過國網中心提供的可信資訊核對取得的指紋，再將已確認的值填入 `nano4.env` 相應欄位；掃描結果本身不代表主機身分已獲驗證。
`nano4.env`範例如下，除`SLURM_SSH_HOST_FINGERPRINT`、`SLURM_SFTP_HOST_FINGERPRINT`外，其餘欄位設定如下
- `SLURM_SSH_USER`：請根據iservice主機帳號修改，由使用者設定
- `SLURM_REMOTE_WORKSPACE`：Nano4登入節點上的目錄，請先確保路徑存在，由使用者設定
- `SLURM_LOCAL_JOB_WORKSPACE`：提交的job在本地上的工作路徑，可由Agent設定
- `SLURM_LOCAL_ARTIFACTS`：提交job下載到本地時的儲存路徑，可由Agent設定
- `SLURM_POLICY_PATH`：提交工作時的派工政策檔案路徑，可由Agent設定

```env
# Copy these entries into the OpenClaw Gateway account's ~/.openclaw/.env.
# Replace every <...> value with a real absolute path or account name.
# slurm-agent reads process.env; it does not load this file itself.

SLURM_SSH_HOST=nano4.nchc.org.tw
SLURM_SSH_PORT=22
SLURM_SSH_USER=<NCHC_ACCOUNT>
SLURM_SSH_AUTH_MODE=keyboard-interactive-manual
SLURM_SSH_HOST_FINGERPRINT=

# Nano4 uses a separate transfer SSH connection for SFTP.
SLURM_SFTP_HOST=nano4.nchc.org.tw
SLURM_SFTP_PORT=2222
SLURM_SFTP_HOST_FINGERPRINT=

# This path must be available at the same location on the login, transfer,
# and eligible compute nodes. Confirm it with the cluster operator.
SLURM_REMOTE_WORKSPACE=<ABSOLUTE_SHARED_REMOTE_WORKSPACE>

# These paths are on the machine running slurm-agent, not on Nano4.
SLURM_LOCAL_JOB_WORKSPACE=<ABSOLUTE_LOCAL_JOB_WORKSPACE>
SLURM_LOCAL_ARTIFACTS=<ABSOLUTE_LOCAL_ARTIFACT_DIRECTORY>
SLURM_POLICY_PATH=<ABSOLUTE_LOCAL_POLICY_YAML>

# Add SLURM_REMOTE_APPTAINER_PATH, SLURM_REMOTE_SRUN_PATH, or
# SLURM_REMOTE_MODULECMD_PATH only if Nano4 uses non-default locations.
# Do not set SLURM_SSH_KEY_PATH, SLURM_SSH_PASSWORD,
# SLURM_SSH_PASSWORD_AUTH_METHOD, or SLURM_SSH_PUSH_AUTH in manual mode.
```

## 3. 建立持久化連線

連線配置就緒後，讓 Agent 先建立一個持久化連線，使用以下prompt
```md
替我使用`slurm-agent session open`開啟連線。請使用`nano4.env`作為環境變數。
```
Agent會進入到登入詢問流程，建議使用OTP PUSH，並輸入密碼。

## 4. 讓 Agent 取得資源，並建立policy

Policy的功用是不讓Agent送出任意請求，以免造成意外。
Policy的建立也可以交由Agent進行，使用以下prompt
```md
替我探測目前主機上的資源，並建立`slurm-agent-policy.yaml`。
注意，在nano4上的工作至少需要配置一個gpu。
配置完成後，請將policy提供給我審查。

各佇列最高限制如下

| 佇列 | 單一計畫（account）於本佇列的 GPU 配置上限 | 單一工作可使用的 GPU 數量範圍 | 單一工作最長執行時間（小時） | 每位用戶最多執行工作數 | 每位用戶最多等待工作數 |
| --- | --- | --- | --- | --- | --- |
| dev | 64 | 16–32 | 1 | 1 | 1 |
| 8gpus | 64 | 1–8 | 48 | 4 | 5 |
| 16gpus | 64 | 9–16 | 48 | 4 | 5 |
| 32gpus | 128 | 17–32 | 36 | 4 | 5 |
| 64gpus | 128 | 33–64 | 36 | 2 | 4 |
| 128gpus | 256 | 65–128 | 24 | 2 | 2 |
| 256gpus | 256 | 129–256 | 12 | 1 | 1 |
```
接著Agent會主動使用唯讀工具探測nano4上帳號的可用資源並建立`slurm-agent-policy.yaml`。

> 最佳實踐應該是配置完草案後，將`nano4.env`中的`SLURM_POLICY_PATH`與`slurm-agent-policy.yaml`移動到Agent無法進行修改的路徑，否則Agent仍能夠自由修改policy。

## 5. 實際派工測試

policy與env設置完後，即可派工到nano4。使用以下prompt進行測試
```md
請替我寫一個測試腳本，測試能夠正常派工、監測、收取log與artifact。
```
Agent應可透過cli介面自由進行派工。

> Apptainer 或 venv 可使用既有環境並設定 policy alias。若 policy 已配置來源／套件 recipe 與大小限制，也可請 Agent 使用 `slurm-agent image pull ALIAS` 或 `slurm-agent venv create ALIAS` 準備新環境；參見[執行環境準備](../../skills/agent-slurm-cli/references/runtime-preparation.md)。

