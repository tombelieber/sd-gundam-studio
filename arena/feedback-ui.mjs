import { normalizeLocale } from './locale.mjs'

export const FEEDBACK_ENDPOINT = '/api/feedback'
export const FEEDBACK_CATEGORIES = Object.freeze(['bug', 'idea', 'balance', 'praise'])

// Strictly player-facing 7-locale copy. Zero internal jargon, zero private emails,
// zero third-party IP/brand names, and zero HK slang in zh-TW.
export const FEEDBACK_COPY = Object.freeze({
  en: {
    navLabel: 'Feedback',
    buttonTitle: 'Send Private Feedback',
    modalTitle: 'Private Feedback',
    privacyNote: 'Private — sent directly to the creator only. Never posted publicly.',
    categoryLabel: 'Topic',
    categories: { bug: 'Bug', idea: 'Idea', balance: 'Balance', praise: 'Praise' },
    messageLabel: 'Your message',
    messagePlaceholder: 'Found a bug, want a new feature, or have balance notes? Tell us here…',
    contactLabel: 'Reply email or handle (optional)',
    contactPlaceholder: 'you@example.com or @handle if you want a reply',
    submit: 'Send privately',
    submitting: 'Sending…',
    tooShort: 'Please write at least 5 characters.',
    rateLimited: 'Too many messages sent recently. Please try again in a few minutes.',
    sendError: 'Could not send right now. Your text is safe — please try again.',
    sentTitle: 'Message sent privately',
    sentBody: 'Thank you for helping improve SD Gundam Studio. Only the creator can read this.',
    sendAnother: 'Send another note',
    openFeedbackCta: 'Send private feedback',
    updatesHeading: 'Send Private Feedback',
    updatesLead: 'Spot a bug, have an idea, or want to leave a note? Messages go directly to the creator — never shown publicly.'
  },
  'zh-HK': {
    navLabel: '意見',
    buttonTitle: '私密意見箱',
    modalTitle: '私密意見箱',
    privacyNote: '私密發送 — 只會直接交到製作者手上，絕唔會公開顯示。',
    categoryLabel: '分類',
    categories: { bug: '問題回報', idea: '新點子', balance: '平衡建議', praise: '打氣留言' },
    messageLabel: '留言內容',
    messagePlaceholder: '遇到 Bug、有新構想、覺得武器太強太弱，或者想講句嘢？直接話我知…',
    contactLabel: '聯絡電郵或帳號（選填）',
    contactPlaceholder: '想我覆你可以留 Email 或 @帳號',
    submit: '私密送出',
    submitting: '傳送中…',
    tooShort: '請至少輸入 5 個字。',
    rateLimited: '短時間內傳送太多訊息，請幾分鐘後再試。',
    sendError: '暫時未能送出，你打咗嘅內容仲喺度，請再試一次。',
    sentTitle: '已私密送出',
    sentBody: '多謝你嘅寶貴意見，只會由製作者親自閱讀，協助繼續打磨遊戲！',
    sendAnother: '再寫一則',
    openFeedbackCta: '寫私密意見',
    updatesHeading: '私密意見箱',
    updatesLead: '發現 Bug、有新構想或者想留低建議？留言會直接私密送到製作者，唔會公開顯示。'
  },
  'zh-TW': {
    navLabel: '意見',
    buttonTitle: '私密意見箱',
    modalTitle: '私密意見箱',
    privacyNote: '私密傳送 — 僅直接送交製作者閱讀，絕不會公開顯示。',
    categoryLabel: '分類',
    categories: { bug: '問題回報', idea: '功能許願', balance: '平衡建議', praise: '鼓勵留言' },
    messageLabel: '留言內容',
    messagePlaceholder: '遇到異常、有新點子、想調整平衡，或單純留言打氣？歡迎直接告訴我們…',
    contactLabel: '聯絡信箱或帳號（選填）',
    contactPlaceholder: '若希望收到回覆，可留下 Email 或 @帳號',
    submit: '私密送出',
    submitting: '傳送中…',
    tooShort: '請至少輸入 5 個字。',
    rateLimited: '短時間內傳送次數過多，請稍候幾分鐘再試。',
    sendError: '目前無法送出，您的內容仍保留在欄位中，請再試一次。',
    sentTitle: '已私密送出',
    sentBody: '感謝您的寶貴回饋，只有製作者本人能閱讀這則訊息！',
    sendAnother: '再送出另一則',
    openFeedbackCta: '填寫私密意見',
    updatesHeading: '私密意見箱',
    updatesLead: '發現異常、有新建議或想留言給我們？所有訊息都只會私密送達製作者，不會公開顯示。'
  },
  'zh-CN': {
    navLabel: '反馈',
    buttonTitle: '私密反馈箱',
    modalTitle: '私密反馈箱',
    privacyNote: '私密发送 — 仅直接送达作者阅读，绝不会公开显示。',
    categoryLabel: '分类',
    categories: { bug: '问题反馈', idea: '功能建议', balance: '平衡建议', praise: '鼓励留言' },
    messageLabel: '留言内容',
    messagePlaceholder: '遇到问题、有新想法、想调整平衡，或者留言支持？欢迎直接告诉我们…',
    contactLabel: '联系邮箱或账号（选填）',
    contactPlaceholder: '如需回复，可留下 Email 或 @账号',
    submit: '私密发送',
    submitting: '发送中…',
    tooShort: '请至少输入 5 个字符。',
    rateLimited: '短时间内发送过于频繁，请几分钟后再试。',
    sendError: '暂时无法发送，您输入的内容已保留，请重试。',
    sentTitle: '已私密发送',
    sentBody: '感谢你的宝贵反馈，只有作者本人可以看到这条消息！',
    sendAnother: '再发送一条',
    openFeedbackCta: '提交私密反馈',
    updatesHeading: '私密反馈箱',
    updatesLead: '发现问题、有新想法或想提建议？所有留言只会私密送达作者，不会公开展示。'
  },
  ja: {
    navLabel: '要望',
    buttonTitle: '非公開フィードバック',
    modalTitle: '非公開フィードバック',
    privacyNote: '完全非公開 — 制作者本人にのみ送信され、公開されることはありません。',
    categoryLabel: '種別',
    categories: { bug: '不具合', idea: 'アイデア', balance: 'バランス', praise: '応援' },
    messageLabel: 'メッセージ',
    messagePlaceholder: 'バグ報告や新機能の要望、バランス調整の感想などお気軽にどうぞ…',
    contactLabel: '返信先メール・ID（任意）',
    contactPlaceholder: '返信をご希望の場合のみ Email または @ID を入力',
    submit: '非公開で送信',
    submitting: '送信中…',
    tooShort: '5文字以上入力してください。',
    rateLimited: '短時間に送信が集中しています。数分後にお試しください。',
    sendError: '送信できませんでした。入力内容は保持されています。再度お試しください。',
    sentTitle: '非公開で送信しました',
    sentBody: 'フィードバックありがとうございます。制作者本人のみが確認します。',
    sendAnother: 'もう1件送る',
    openFeedbackCta: '非公開で要望を送る',
    updatesHeading: '非公開フィードバック',
    updatesLead: '不具合やご要望、ご感想があれば制作者へ直接メッセージを送れます（非公開）。'
  },
  ko: {
    navLabel: '의견',
    buttonTitle: '비공개 피드백',
    modalTitle: '비공개 피드백',
    privacyNote: '비공개 전송 — 제작자에게만 직접 전달되며 절대 공개되지 않습니다.',
    categoryLabel: '분류',
    categories: { bug: '버그', idea: '아이디어', balance: '밸런스', praise: '응원' },
    messageLabel: '메시지',
    messagePlaceholder: '버그 제보, 새 기능 아이디어, 밸런스 의견을 편하게 남겨 주세요…',
    contactLabel: '회신 이메일 또는 계정 (선택)',
    contactPlaceholder: '답변을 원하시면 Email 또는 @계정 입력',
    submit: '비공개로 보내기',
    submitting: '전송 중…',
    tooShort: '최소 5자 이상 입력해 주세요.',
    rateLimited: '잠시 후 다시 시도해 주세요. 전송 횟수 제한에 도달했습니다.',
    sendError: '지금은 전송하지 못했습니다. 작성하신 내용은 그대로 유지됩니다.',
    sentTitle: '비공개로 전송되었습니다',
    sentBody: '소중한 의견 감사합니다. 제작자만 이 메시지를 읽을 수 있습니다.',
    sendAnother: '추가 의견 보내기',
    openFeedbackCta: '비공개 의견 보내기',
    updatesHeading: '비공개 피드백',
    updatesLead: '버그나 아이디어가 있나요? 모든 메시지는 제작자에게만 비공개로 전달됩니다.'
  },
  th: {
    navLabel: 'ข้อเสนอแนะ',
    buttonTitle: 'ส่งความคิดเห็นส่วนตัว',
    modalTitle: 'กล่องข้อความส่วนตัว',
    privacyNote: 'ส่วนตัว — ส่งถึงผู้พัฒนาโดยตรงเท่านั้น และจะไม่แสดงต่อสาธารณะ',
    categoryLabel: 'หัวข้อ',
    categories: { bug: 'แจ้งบั๊ก', idea: 'ไอเดียใหม่', balance: 'สมดุลเกม', praise: 'ให้กำลังใจ' },
    messageLabel: 'ข้อความของคุณ',
    messagePlaceholder: 'พบบั๊ก อยากได้ฟีเจอร์ใหม่ หรือมีข้อเสนอเรื่องสมดุล? พิมพ์บอกได้เลย…',
    contactLabel: 'อีเมลหรือบัญชีติดต่อกลับ (ไม่บังคับ)',
    contactPlaceholder: 'ใส่อีเมลหรือ @บัญชี หากต้องการให้ตอบกลับ',
    submit: 'ส่งแบบส่วนตัว',
    submitting: 'กำลังส่ง…',
    tooShort: 'กรุณาพิมพ์อย่างน้อย 5 ตัวอักษร',
    rateLimited: 'ส่งข้อความบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่',
    sendError: 'ส่งไม่สำเร็จในขณะนี้ ข้อความของคุณยังอยู่ครบ กรุณาลองอีกครั้ง',
    sentTitle: 'ส่งข้อความส่วนตัวแล้ว',
    sentBody: 'ขอบคุณสำหรับข้อเสนอแนะ มีเพียงผู้พัฒนาเท่านั้นที่อ่านข้อความนี้ได้',
    sendAnother: 'ส่งข้อความเพิ่ม',
    openFeedbackCta: 'ส่งความคิดเห็นส่วนตัว',
    updatesHeading: 'ส่งความคิดเห็นส่วนตัว',
    updatesLead: 'พบบั๊กหรือมีไอเดียใหม่? ข้อความทั้งหมดจะส่งตรงถึงผู้พัฒนาแบบส่วนตัวเท่านั้น'
  }
})

export function resolveFeedbackCopy(locale) {
  const code = normalizeLocale(locale)
  return FEEDBACK_COPY[code] || FEEDBACK_COPY.en
}

export function syncFeedbackButton(button, locale) {
  if (!button) return
  const copy = resolveFeedbackCopy(locale)
  const label = button.querySelector('.fb-label')
  if (label) label.textContent = copy.navLabel
  button.title = copy.buttonTitle
  button.setAttribute('aria-label', copy.buttonTitle)
}

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

const LOCK_SVG = '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
const CHECK_SVG = '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 12.5l2.7 2.7L16.5 9.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'

export function mountFeedbackForm({
  container,
  locale = 'en',
  surface = 'hangar',
  toast,
  getContext,
  onSubmitted
}) {
  if (!container) return null
  const code = normalizeLocale(locale) || 'en'
  const copy = resolveFeedbackCopy(code)
  let category = 'idea'
  let busy = false

  const uid = `fb-${surface}-${Math.random().toString(36).slice(2, 8)}`

  const renderForm = () => {
    const catButtons = FEEDBACK_CATEGORIES.map(cat =>
      `<button type="button" class="fb-cat" data-cat="${cat}" aria-pressed="${String(category === cat)}">${esc(copy.categories[cat])}</button>`
    ).join('')

    container.innerHTML =
      `<form class="fb-wrap" novalidate>` +
        `<div class="fb-privacy">${LOCK_SVG}<span>${esc(copy.privacyNote)}</span></div>` +
        `<div class="fb-field">` +
          `<span class="fb-label-text">${esc(copy.categoryLabel)}</span>` +
          `<div class="fb-cats" role="group" aria-label="${esc(copy.categoryLabel)}">${catButtons}</div>` +
        `</div>` +
        `<label class="fb-field" for="${uid}-msg">` +
          `<span class="fb-label-row"><span class="fb-label-text">${esc(copy.messageLabel)}</span><span class="fb-counter" id="${uid}-count">0 / 1200</span></span>` +
          `<textarea id="${uid}-msg" class="fb-textarea" name="message" rows="4" minlength="5" maxlength="1200" required placeholder="${esc(copy.messagePlaceholder)}"></textarea>` +
        `</label>` +
        `<label class="fb-field" for="${uid}-contact">` +
          `<span class="fb-label-text">${esc(copy.contactLabel)}</span>` +
          `<input id="${uid}-contact" class="fb-input" name="contact" type="text" maxlength="120" autocomplete="email" placeholder="${esc(copy.contactPlaceholder)}">` +
        `</label>` +
        `<input class="fb-hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">` +
        `<p class="fb-error" role="alert" hidden></p>` +
        `<div class="fb-foot">` +
          `<button type="submit" class="fb-submit">${esc(copy.submit)}</button>` +
        `</div>` +
      `</form>`

    const form = container.querySelector('form')
    const msgEl = form.querySelector(`#${uid}-msg`)
    const countEl = form.querySelector(`#${uid}-count`)
    const contactEl = form.querySelector(`#${uid}-contact`)
    const hpEl = form.querySelector('.fb-hp')
    const errEl = form.querySelector('.fb-error')
    const submitBtn = form.querySelector('.fb-submit')

    const showErr = text => {
      errEl.textContent = text
      errEl.hidden = !text
    }

    for (const btn of form.querySelectorAll('.fb-cat')) {
      btn.onclick = () => {
        category = btn.dataset.cat || 'idea'
        for (const other of form.querySelectorAll('.fb-cat')) {
          other.setAttribute('aria-pressed', String(other === btn))
        }
      }
    }

    msgEl.oninput = () => {
      countEl.textContent = `${msgEl.value.length} / 1200`
      if (!errEl.hidden && msgEl.value.trim().length >= 5) showErr('')
    }

    form.onsubmit = async e => {
      e.preventDefault()
      if (busy) return
      const message = msgEl.value.trim()
      if (message.length < 5) {
        showErr(copy.tooShort)
        msgEl.focus()
        return
      }
      showErr('')
      busy = true
      submitBtn.disabled = true
      submitBtn.setAttribute('aria-busy', 'true')
      submitBtn.textContent = copy.submitting

      const ctx = (typeof getContext === 'function' ? getContext() : null) || {}
      const payload = {
        category,
        message,
        contact: contactEl.value.trim(),
        website: hpEl.value,
        surface,
        locale: code,
        revision: ctx.revision || '',
        viewport: ctx.viewport || `${window.innerWidth}x${window.innerHeight}`,
        pilotName: ctx.pilotName || ''
      }

      try {
        const res = await fetch(FEEDBACK_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        })
        if (res.status === 429) {
          showErr(copy.rateLimited)
        } else if (!res.ok) {
          showErr(copy.sendError)
        } else {
          renderDone()
          toast?.(copy.sentTitle)
          onSubmitted?.()
          return
        }
      } catch {
        showErr(copy.sendError)
      } finally {
        busy = false
        if (submitBtn.isConnected) {
          submitBtn.disabled = false
          submitBtn.removeAttribute('aria-busy')
          submitBtn.textContent = copy.submit
        }
      }
    }
  }

  const renderDone = () => {
    container.innerHTML =
      `<div class="fb-done" role="status">` +
        `<div class="fb-done-icon">${CHECK_SVG}</div>` +
        `<h3>${esc(copy.sentTitle)}</h3>` +
        `<p>${esc(copy.sentBody)}</p>` +
        `<button type="button" class="fb-again">${esc(copy.sendAnother)}</button>` +
      `</div>`
    const again = container.querySelector('.fb-again')
    if (again) again.onclick = () => renderForm()
  }

  renderForm()
  return copy
}
