import server from "./app.config";

const port = Number(process.env.GAME_PORT ?? process.env.PORT ?? 2567);
server.listen(port).then(() => console.log(`Game server ready on port ${port}`));
