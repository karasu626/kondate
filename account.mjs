import { consentControl, legalLinks } from './legal.mjs';

export const inviteJoinError = {
  invalid_code: '招待コードを確認してください。期限切れ、または使用済みの可能性があります。',
  already_member: 'すでに家族に参加しています。別の家族に参加するには、今の家族から抜けてください。',
  rate_limited: 'コードを試せる回数に達しました。1時間ほど待ってからお試しください。',
};

export const signupInviteError = '招待コードが必要です。招待した人に新しいコードをもらってください';
export const normalizeSignupInvite = value => {
  const code = String(value ?? '').trim().toUpperCase();
  return /^(?:[A-HJ-NP-Z2-9]{8}|[A-HJ-NP-Z2-9]{12})$/.test(code) ? code : '';
};

const tokyoDateTime = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23',
});

export function displayDateTime(value) {
  const date = value ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) return '日時未確認';
  const parts = Object.fromEntries(tokyoDateTime.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.month}月${parts.day}日 ${Number(parts.hour)}:${parts.minute}`;
}

export function buildInviteLink(href, code) {
  const link = new URL('./', href);
  link.hash = 'join=' + code;
  return link.href;
}

export const recoveryWaitSeconds = (deadline,now = Date.now()) =>
  Number.isFinite(deadline) ? Math.max(0,Math.ceil((deadline-now)/1000)) : 0;

export function accountViews({ title, field, input, select, icon, escape: e }) {
  const email = autocomplete => field('メールアドレス',
    input('email', '', `type="email" required placeholder="入力" inputmode="email" autocapitalize="off" autocomplete="${autocomplete}" maxlength="254"`));
  const password = (label, name, autocomplete, hint = '入力') => field(label,
    input(name, '', `type="password" required placeholder="${hint}" autocomplete="${autocomplete}" ${autocomplete === 'new-password' ? 'minlength="8"' : ''}`));
  const newPasswords = () => password('パスワード', 'password', 'new-password', '8文字以上') +
    password('確認', 'confirm', 'new-password', 'もう一度');
  const submit = action => `<div class="actions"><button class="primary">${action}</button></div>`;
  const link = (path, label) => `<a class="list-row" href="#${path}"><span>${label}</span>${icon('chevron-right')}</a>`;
  const back = path => `<a class="back" href="#${path}">${icon('chevron-left')}戻る</a>`;
  const form = (name, rows, attrs = '') => `<form class="surface settings-form" data-form="${name}" ${attrs}>${rows}</form>`;

  return {
    login: pending => title('ログイン') + (pending ? '<p class="keep-note muted">ログインすると招待された家族に参加します。</p>' : '') +
      form('login', email('username') + password('パスワード', 'password', 'current-password') + submit('ログイン')) +
      `<div class="surface screen-section">${link('signup','新規登録')}${link('forgot','パスワードを忘れた')}</div>` + legalLinks(),
    signup: code => back('login') + title('新規登録') +
      form('signup', field('招待コード', input('invite', normalizeSignupInvite(code),
        'aria-required="true" maxlength="12" autocapitalize="characters" autocomplete="off" spellcheck="false"')) +
        email('email') + newPasswords() + legalLinks(true) + consentControl() + submit('アカウントを作る')),
    forgot: remaining => back('login') + title('パスワードを忘れた') +
      form('forgot', email('email') + `<div class="actions"><button class="primary" data-recovery-send
        aria-describedby="recovery-help" ${remaining ? 'disabled' : ''}>${remaining ? `あと${remaining}秒` : '再設定メールを送る'}</button></div>`) +
      '<p class="muted keep-note" id="recovery-help">メールが届かないときは、時間をおいてからもう一度お試しください。</p>',
    reset: account => title('パスワードを再設定') +
      `<p class="muted keep-note">${e(account)}</p>` + form('reset', newPasswords() + submit('保存する')),
    chooser: () => title('家族をはじめる') +
      `<div class="surface">${link('new-household','家族を作る')}${link('join','招待コードで参加する')}</div>`,
    create: () => back('household') + title('家族を作る') +
      form('create', field('家族の名前', input('name', '', 'maxlength="80" placeholder="例：鈴木家"')) + submit('家族を作る')) +
      '<p class="muted keep-note">名前を空欄にすると「わが家」になります。</p>',
    join: code => back('household') + title('家族に参加する') +
      form('join', field('招待コード', input('code', code, 'required minlength="8" maxlength="8" autocapitalize="characters" autocomplete="off" spellcheck="false"')) +
        submit('参加する')),
    members: (members, selected) => `<a class="back" href="#settings/family">${icon('chevron-left')}家族</a>` + title('家族のメンバー') +
      `<div class="surface" id="member-list">${members == null ? '<p class="list-row muted">読み込み中…</p>' :
      members.map(member => `<div class="list-row member"><span>${e(member.email || 'アカウント')}
        <small class="block muted">${member.is_owner ? '管理者' : 'メンバー'}${member.is_self ? '・自分' : ''}</small></span>
        ${member.is_self || members.some(row => row.is_self && row.is_owner)
          ? `<button type="button" class="quiet" data-action="confirm-member" data-id="${e(member.user_id)}">${member.is_self ? '抜ける' : '外す'}</button>` : ''}</div>`).join('')}
      ${link('settings/invite','家族を招待')}</div>` +
      (selected ? `<dialog class="sheet" aria-labelledby="member-confirm-title"><div class="sheet-head">
        <h2 id="member-confirm-title">${selected.is_self ? '家族から抜ける' : 'メンバーを外す'}</h2>
        <button class="icon-button" type="button" data-action="close-member" aria-label="閉じる">${icon('x')}</button></div>
        <p class="list-row">${e(selected.email || 'アカウント')}</p>
        ${selected.is_self && selected.is_owner ? '<p class="muted keep-note">残るメンバーに管理を引き継ぎます。</p>' : ''}
        <button class="primary" type="button" data-action="remove-member" data-id="${e(selected.user_id)}">${selected.is_self ? '家族から抜ける' : 'メンバーを外す'}</button></dialog>` : ''),
    invite: (invite, url) => `<a class="back" href="#settings/members">${icon('chevron-left')}家族のメンバー</a>` + title('家族を招待') +
      (invite ? `<div class="surface invite-card"><p>招待コード</p><p class="reading invite-code">${e(invite.code)}</p>
        <p class="muted">${e(displayDateTime(invite.expires_at))}まで・1回限り</p>
        <label class="invite-link"><span>招待リンク</span><textarea id="share-link" readonly rows="2">${e(url)}</textarea></label>
        <div class="actions"><button class="primary" data-action="share-invite">招待リンクを共有</button>
        <button class="quiet" data-action="copy-invite">リンクをコピー</button>
        <button class="quiet" data-action="copy-code">コードをコピー</button>
        <button class="quiet" data-action="issue-invite">新しい招待コードを発行する</button></div></div>`
        : '<p class="keep-note muted">招待コードは48時間有効で、1人が参加できます。</p><button class="primary" data-action="issue-invite">招待コードを発行する</button>'),
    account: emailValue => `<a class="back" href="#settings">${icon('chevron-left')}設定</a>` + title('アカウント') +
      `<div class="surface"><p class="list-row"><span>メールアドレス</span><span>${e(emailValue || '')}</span></p>
      ${link('settings/account/delete','アカウントを削除')}</div>`,
    deletion: (details, step) => `<a class="back" href="#settings/account">${icon('chevron-left')}アカウント</a>` +
      title('アカウントを削除') + (!details ? '<p class="empty">読み込み中…</p>' : details.role === 'owner' ?
      '<p class="surface keep-note">オーナーは退会できません。</p>' : step === 1 ?
      `<section class="surface delete-account-section"><p><strong>元に戻せません。</strong> ログイン情報、共有したレシピ写真、ご意見の添付画像を削除します。</p>
        <p>${details.members.length > 1 ? 'ほかのメンバーの家族データは残ります。' :
          details.members.length ? 'メンバーがあなた1人なので、家族のデータと写真も削除します。' : 'あなたのアカウントを削除します。'}</p>
        <button type="button" class="primary" data-action="account-delete-next">確認へ進む</button></section>` :
      `<form class="surface settings-form" data-form="delete-account">
        <p class="keep-note">アカウントのメールアドレスを入力して確定してください。</p>
        ${details.members.length > 1 && details.members.some(member => member.is_self && member.is_owner) ?
          field('家族の管理を引き継ぐ人',select('successor',{'':'選んでください',...Object.fromEntries(details.members
            .filter(member=>!member.is_self).map(member=>[member.user_id,member.email||'メンバー']))},'')) : ''}
        ${email('email')}
        <div class="actions"><button class="primary delete-account-button">アカウントを削除する</button>
        <button class="quiet" type="button" data-action="account-delete-back">前の確認へ戻る</button></div></form>`),
    changePassword: () => back('settings') + title('パスワードを変更') +
      form('change-password',
        password('今のパスワード', 'current', 'current-password') +
        password('新しいパスワード', 'password', 'new-password', '8文字以上') +
        password('確認', 'confirm', 'new-password', 'もう一度') + submit('変更する'), 'novalidate'),
  };
}

const draftName = member => (member.email?.split('@')[0] || '家族').normalize('NFKC').slice(0,40);
const nameKey = name => name?.normalize('NFKC').trim().toLowerCase();

export function reconcilePeople(people, members) {
  const linked = new Set(people.map(person => person.accountId));
  const missing = members.filter(member => !linked.has(member.user_id));
  if (!missing.length) return people;
  return [...people, ...missing.map(member => ({
    id: 'account-' + member.user_id, accountId: member.user_id, name: draftName(member),
    temporaryName: true, allergiesConfirmed: false, sex: 'private', activity: 'medium', inMenu: true,
  }))];
}

export function profileLinkCandidates(people, actor) {
  const account = people.find(person => person.accountId === actor);
  return account?.temporaryName ? people.filter(person => !person.accountId && nameKey(person.name) === nameKey(account.name)) : [];
}

export function linkProfile(people, actor, id) {
  const manual = profileLinkCandidates(people, actor).find(person => person.id === id);
  if (!manual) return people;
  const generated = people.find(person => person.accountId === actor);
  const combine = key => [...new Set([...(manual[key] ?? []), ...(generated[key] ?? [])])];
  return people.filter(person => person !== generated).map(person => person === manual ?
    { ...manual, accountId: actor, temporaryName: false,
      allergies: combine('allergies'), dislikes: combine('dislikes'), allergiesConfirmed: generated.allergiesConfirmed } : person);
}
