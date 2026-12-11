import { Game } from './app/game';
import './ui/hud.css';

const canvas = document.querySelector<HTMLCanvasElement>('#view');
const ui = document.querySelector<HTMLElement>('#ui');
if (!canvas || !ui) throw new Error('Не найдена сцена игры.');

const game = new Game(canvas, ui);
game.start();

canvas.addEventListener('contextmenu', (event) => event.preventDefault());
