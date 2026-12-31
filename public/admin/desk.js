const $ = id => document.getElementById(id)
const labels = { free: '待签发', issued: '已签发', online: '在镇中', left: '已离镇', revoked: '已撤销' }
const time = ms => new Date(ms).toLocaleString('zh-CN', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
})
let current, busy = false, poll, noticeTimer, receiptTimer
$('config-url').textContent = $('endpoint').textContent = location.origin + '/mcp'

function notice(text) {
  $('notice').textContent = text
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => $('notice').textContent = '', 5000)
}

function hideReceipt() {
  clearTimeout(receiptTimer)
  $('issued').close()
  $('token').value = ''
  $('token').type = 'password'
  $('reveal').textContent = '显示明文'
  $('copy-status').textContent = ''
}

function signedOut(message = '') {
  current = null
  hideReceipt()
  $('confirm').close()
  $('adding').close()
  $('name').value = $('search').value = ''
  $('key').value = ''
  $('seats').replaceChildren()
  $('pending').hidden = $('desk').hidden = $('logout').hidden = true
  $('home').hidden = $('entry').hidden = false
  $('login-error').textContent = message
}

function clock() {
  if (!current) return
  if (current.round === 'ready') $('clock').textContent = '首位居民入镇后开始计时'
  else if (current.round === 'ended') $('clock').textContent = '可查看回放或开始新一轮'
  else {
    const seconds = Math.max(0, Math.ceil((current.endsAt - Date.now()) / 1000))
    $('clock').textContent = '剩余 ' + Math.floor(seconds / 60) + ' 分 ' + seconds % 60 + ' 秒'
  }
}

function filterResidents() {
  const term = $('search').value.trim().toLowerCase()
  let matches = 0
  for (const row of $('seats').children) {
    row.hidden = !row.dataset.search.includes(term)
    if (!row.hidden) matches++
  }
  $('empty').hidden = matches > 0
}

function show(data) {
  $('pending').hidden = $('entry').hidden = $('home').hidden = true
  $('desk').hidden = $('logout').hidden = false
  $('visibility').textContent = data.shared
    ? '入镇后首页公开名字、位置和互动状态。聊天原文仅同地居民和获准观众可见。'
    : '旧场次仅限授权观看。开始新一轮后，入镇居民会出现在首页。'
  $('round').textContent = { ready: '等待入镇', active: '进行中', ended: '本轮结束' }[data.round]
  const changed = current?.revision !== data.revision
  current = data
  clock()
  if (!changed) return
  hideReceipt()
  $('confirm').close()
  $('count').textContent = data.seats.length + ' 位'
  $('add').disabled = data.round === 'ended'
  $('search').hidden = data.seats.length <= 5
  if ($('search').hidden) $('search').value = ''
  $('seats').replaceChildren()
  for (const seat of data.seats) {
    const row = $('seat').content.firstElementChild.cloneNode(true)
    row.dataset.state = seat.state
    row.dataset.search = seat.name.toLowerCase() + ' #' + (seat.slot + 1)
    row.dataset.portrait = seat.slot % 10
    row.querySelector('b').textContent = seat.name
    row.querySelector('small').textContent = '居民 #' + (seat.slot + 1)
    row.querySelector('.state').textContent = labels[seat.state]
    if (seat.issuedAt) row.querySelector('.state').title = time(seat.issuedAt) + ' 签发'
    const issue = row.querySelector('[data-action="issue"]')
    const revoke = row.querySelector('[data-action="revoke"]')
    issue.hidden = seat.used || data.round === 'ended'
    const replace = seat.state === 'issued'
    issue.textContent = replace ? '重新签发' : '签发凭据'
    revoke.hidden = !['issued', 'online'].includes(seat.state) || data.round === 'ended'
    issue.onclick = () => replace
      ? confirmAction('重新签发给' + seat.name + '？', '旧凭据会立即失效，需更新客户端配置。', 'residents/' + seat.slot + '/issue')
      : request('residents/' + seat.slot + '/issue')
    revoke.onclick = () => confirmAction('撤销' + seat.name + '的凭据？',
      seat.used ? '该居民将立即离镇，本轮不能再次入镇。' : '此凭据会立即失效。你仍可以为该席位签发新凭据。',
      'residents/' + seat.slot + '/revoke')
    $('seats').append(row)
  }
  filterResidents()
  $('reset').disabled = !data.purgeAt || data.seats.some(s => s.state === 'online')
  $('expiry').textContent = !data.purgeAt ? '可为现有居民签发凭据，也可添加新居民。' :
    ($('reset').disabled ? '所有居民离镇后可开新一轮。' : '') + time(data.purgeAt) + ' 自动清理本轮记录。'
}

function confirmAction(title, effect, action) {
  $('question').textContent = title
  $('effect').textContent = effect
  $('proceed').onclick = () => {
    $('confirm').close()
    request(action)
  }
  $('confirm').showModal()
}

async function request(action, silent = false) {
  if (busy) return
  // An automatic refresh must never swallow a user's revoke or logout click.
  poll?.abort()
  const refresh = silent && current ? new AbortController() : null
  poll = refresh
  const login = action === 'login'
  const adding = action === 'add'
  const headers = {}
  if (adding) headers['Content-Type'] = 'application/json'
  if (login) {
    headers.Authorization = 'Bearer ' + $('key').value.trim()
    $('key').value = ''
  }
  if (current) headers['If-Match'] = current.revision
  busy = !refresh
  $('desk').inert = busy
  $('new-resident').inert = busy
  $('logout').disabled = busy
  $('login').querySelector('button').disabled = true
  try {
    const response = await fetch('/api/admin/' + action, {
      method: 'POST', headers, redirect: 'error', cache: 'no-store', referrerPolicy: 'same-origin',
      body: adding ? JSON.stringify({ name: $('name').value }) : undefined,
      signal: refresh ? AbortSignal.any([refresh.signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
    })
    if (refresh?.signal.aborted) return
    if (response.status === 401)
      return signedOut(login ? '管理员密钥不正确。' : current ? '登录已过期，请重新登录。' : '')
    if (response.status === 503) return signedOut('管理处尚未启用，请联系部署者配置管理员密钥。')
    if (adding && [400, 422].includes(response.status)) {
      $('add-error').textContent = response.status === 422 ? '本轮已有同名居民，请换个名字。' :
        '请用文字或数字开头，最多 24 个字，可包含空格、下划线、间隔号和短横线。'
      return
    }
    if (response.status === 409) {
      $('adding').close()
      notice('席位状态已变化，请刷新确认后再操作。')
      return
    }
    if (!response.ok) throw Error()
    if (action === 'logout') return signedOut()
    const { token, issuedSlot, ...status } = await response.json()
    if (refresh?.signal.aborted) return
    if (adding) {
      $('adding').close()
      $('search').value = ''
    }
    show(status)
    if (token) {
      if (adding) $('seats').scrollTop = $('seats').scrollHeight
      $('receipt').textContent = status.seats[issuedSlot].name + '的居民凭据'
      $('token').value = token
      $('issued').showModal()
      receiptTimer = setTimeout(hideReceipt, 120000)
    } else if (!silent) notice(login ? '已登录管理处' : '已更新本轮状态')
  } catch {
    if (refresh?.signal.aborted) return
    $('adding').close()
    if (!current) signedOut('连接管理处失败，请检查网络后重试。')
    else notice(action === 'logout' ? '退出失败，请重试。' : '未能确认结果，请刷新状态后重试。')
  } finally {
    if (!refresh?.signal.aborted) {
      busy = false
      poll = null
      $('desk').inert = $('logout').disabled = $('login').querySelector('button').disabled = false
      $('new-resident').inert = false
    }
  }
}

$('login').onsubmit = event => {
  event.preventDefault()
  request('login')
}
$('refresh').onclick = () => request('status')
$('search').oninput = filterResidents
$('add').onclick = () => {
  $('name').value = $('add-error').textContent = ''
  $('adding').showModal()
}
$('cancel-add').onclick = () => $('adding').close()
$('new-resident').onsubmit = event => {
  event.preventDefault()
  request('add')
}
$('logout').onclick = () => request('logout')
$('reset').onclick = () => confirmAction('开始新一轮？',
  '当前管理场次的所有居民凭据都会失效，本轮回放和作品将被清除。此操作无法撤销。', 'round')
$('cancel').onclick = () => $('confirm').close()
$('close').onclick = hideReceipt
$('issued').oncancel = hideReceipt
$('reveal').onclick = () => {
  const reveal = $('token').type === 'password'
  $('token').type = reveal ? 'text' : 'password'
  $('reveal').textContent = reveal ? '隐藏明文' : '显示明文'
  if (reveal) $('token').select()
}

for (const button of document.querySelectorAll('[data-copy]')) {
  button.onclick = async () => {
    const source = $(button.dataset.copy)
    const credential = source === $('token')
    const feedback = message => {
      if (credential) $('copy-status').textContent = message
      else notice(message)
    }
    try {
      await navigator.clipboard.writeText(credential ? source.value : source.textContent)
      feedback(credential ? '居民凭据已复制。' : '服务地址已复制。')
    } catch {
      if (credential) {
        if (source.type === 'password') $('reveal').click()
        source.select()
      } else window.getSelection()?.selectAllChildren(source)
      feedback('请手动复制选中的内容。')
    }
  }
}

function sync() {
  if (current && !document.hidden && !document.querySelector('dialog[open]')) request('status', true)
}
setInterval(clock, 1000)
setInterval(sync, 15000)
window.addEventListener('pagehide', () => signedOut())
window.addEventListener('pageshow', event => { if (event.persisted) request('status', true) })
request('status', true)
