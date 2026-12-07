const statusBox = document.getElementById('page-status');
const loginLink = document.getElementById('login-link');
const accountLabel = document.getElementById('account-label');
const uuidNote = document.getElementById('uuid-note');
const accountPanel = document.getElementById('account-panel');
const accountName = document.getElementById('account-name');
const participantUuid = document.getElementById('participant-uuid');
const answerState = document.getElementById('answer-state');
const openFormButton = document.getElementById('open-form-btn');
const logoutButton = document.getElementById('logout-btn');
let csrfToken = '';

function setStatus(message, kind = 'info') {
    statusBox.textContent = message;
    statusBox.className = `form-status ${kind}`;
}

function appendState(title, detail) {
    answerState.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = title;
    const paragraph = document.createElement('p');
    paragraph.textContent = detail;
    answerState.append(strong, paragraph);
}

async function api(path, options = {}) {
    const response = await fetch(path, { credentials: 'same-origin', ...options });
    const body = await response.json().catch(() => ({ success: false, message: '応答を読み取れませんでした。' }));
    if (!response.ok) {
        const error = new Error(body.message || '処理に失敗しました。');
        error.code = body.code;
        error.status = response.status;
        throw error;
    }
    return body;
}

function showAnonymous() {
    csrfToken = '';
    accountLabel.textContent = 'ログイン状態';
    accountName.textContent = 'None';
    participantUuid.textContent = 'None';
    loginLink.classList.remove('hidden');
    logoutButton.classList.add('hidden');
    answerState.classList.remove('answered');
    appendState('ログインしていません', 'ログインしなくても、ボタンからGoogleフォームを開いて回答できます。Discordにログインすると、あとから回答内容を編集できます。');
    openFormButton.textContent = 'ログインせずに回答する';
    setStatus('Discordにログインしていません（ログインは任意です）。', 'info');
}

async function loadStatus() {
    try {
        const result = await api('/api/survey/status');
        if (!result.authenticated) { showAnonymous(); return; }
        csrfToken = result.csrfToken;
        accountLabel.textContent = 'ログイン中';
        accountName.textContent = result.user.username;
        participantUuid.textContent = result.participantUuid;
        loginLink.classList.add('hidden');
        logoutButton.classList.remove('hidden');
        if (result.answered) {
            answerState.classList.add('answered');
            appendState('回答済みです', 'ボタンから以前の回答内容を開き、必要に応じて編集できます。');
            openFormButton.textContent = '回答内容を編集する';
        } else {
            answerState.classList.remove('answered');
            appendState('未回答です', 'ボタンからGoogleフォームを開いて回答してください。');
            openFormButton.textContent = 'Googleフォームで回答する';
        }
        setStatus('Discord認証と回答者UUIDを確認しました。', 'success');
    } catch (error) {
        setStatus(error.message, 'error');
    }
}

openFormButton.addEventListener('click', async () => {
    openFormButton.disabled = true;
    setStatus('安全な回答用URLを発行しています。', 'info');
    try {
        const result = await api('/api/survey/access', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(csrfToken ? { 'X-Reuse-CSRF': csrfToken } : {}) },
            body: '{}',
        });
        window.location.assign(result.url);
    } catch (error) {
        setStatus(error.message, 'error');
        openFormButton.disabled = false;
    }
});

logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    try {
        await api('/api/reuse/logout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
        });
        showAnonymous();
        setStatus('ログアウトしました。', 'success');
    } catch (error) {
        setStatus(error.message, 'error');
    } finally {
        logoutButton.disabled = false;
    }
});

loadStatus();
