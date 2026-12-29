import type { LiveTown } from './live.ts'
import type { TownScene } from './view.ts'

export function watchTown(
  game: Pick<TownScene, 'recording' | 'follow'>,
  live: LiveTown,
  setConnection: (status: string) => void,
  showBoard: () => void,
) {
  const params = new URLSearchParams(location.search)
  let viewCard = params.get('view') === 'board'
  let autoReplay = !viewCard && params.get('replay') === '1'
  let follow = params.get('follow')
  let received = false
  let stream: EventSource | undefined
  const receive = (data: string) => {
    try {
      const snapshot = JSON.parse(data)
      live.receive(snapshot)
      if (snapshot.done) {
        if (!received && !viewCard) autoReplay = true
        stream?.close()
      }
      received = true
      setConnection(snapshot.archived || snapshot.done ? '历史记录' : '直播')
      if (viewCard) {
        viewCard = false
        showBoard()
      }
      if (autoReplay && live.canReplay) {
        autoReplay = false
        live.replay()
      }
      if (
        (follow === '0' || follow === '1' || follow === '2') &&
        live.actors.some((a) => a.index === Number(follow))
      ) {
        game.follow(Number(follow))
        follow = null
      }
    } catch {
      setConnection('数据异常')
    }
  }
  if (game.recording) {
    autoReplay = !viewCard
    receive(game.recording)
    return
  }
  async function connect() {
    const invitation = new URLSearchParams(location.hash.slice(1)).get('watch')
    if (invitation) {
      const res = await fetch('/api/watch', {
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: 'Bearer ' + invitation },
      })
      if (!res.ok) {
        setConnection('邀请失效')
        return
      }
      history.replaceState(null, '', location.pathname + location.search)
    }
    const managed = !invitation && params.get('managed') === '1'
    stream = new EventSource(managed ? '/api/live?managed=1' : '/api/live')
    stream.onmessage = ({ data }) => receive(data)
    stream.onerror = () => {
      setConnection(stream?.readyState === EventSource.CLOSED
        ? managed ? '请重新登录管理端' : '请用观看链接打开'
        : '重连中')
    }
  }
  void connect().catch(() => {
    setConnection('连接失败，请刷新')
  })
}
