import Phaser from 'phaser'
import { bindPanels } from './web/panels.ts'
import { TownScene } from './web/view.ts'
import './web/town.css'

const game = new TownScene()
bindPanels(game)
new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'world',
  backgroundColor: '#88b878',
  banner: false,
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  render: { antialias: true, roundPixels: false },
  audio: { noAudio: true },
  input: { keyboard: false, mouse: false, touch: false },
  scene: game,
})
