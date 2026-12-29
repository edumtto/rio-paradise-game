import "./style.css";
import { Game } from "./game/Game.ts";

const container = document.querySelector<HTMLElement>("#app");
if (!container) throw new Error("Missing #app container");

const game = new Game(container);
game.start();
