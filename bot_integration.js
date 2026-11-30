#!/usr/bin/env node

const express = require("express");
const cors = require("cors");
const axios = require("axios");

const app = express();
app.disable("x-powered-by");
app.use(cors());
app.use(express.json({ limit: "16kb" }));

const PARLIAMENT_URL = process.env.PARLIAMENT_URL || "http://127.0.0.1:5000/api/command";
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
}

const stats = {
    commands: 0,
    players: 0,
    uptime: Date.now(),
};

app.get("/health", (_req, res) => {
    res.json({
        status: "online",
        bot: "Cybra Game Bot",
        uptime: Math.floor((Date.now() - stats.uptime) / 1000),
        commands: stats.commands,
    });
});

app.get("/api/status", (_req, res) => {
    res.json({
        name: "Cybra Game Bot",
        version: "2.0.0",
        running: true,
        commands_processed: stats.commands,
        players: stats.players,
        uptime: Math.floor((Date.now() - stats.uptime) / 1000),
    });
});

app.post("/api/command", async (req, res) => {
    const { command } = req.body || {};
    if (typeof command !== "string" || command.trim().length === 0) {
        return res.status(400).json({ error: "command must be a non-empty string" });
    }
    if (command.length > 500) {
        return res.status(413).json({ error: "command is too long" });
    }

    stats.commands += 1;
    const cmd = command.trim().toLowerCase();
    let response;

    if (cmd.includes("захистити") || cmd.includes("захист") || cmd.includes("protect")) {
        response = "Захист активовано. Персональні дані не відображаються у відповіді.";
    } else if (cmd.includes("борг") || cmd.includes("погасити") || cmd.includes("debt") || cmd.includes("pay")) {
        response = "Цей демонстраційний бот не обробляє платежі та не повертає платіжні реквізити.";
    } else if (cmd.includes("start")) {
        stats.players += 1;
        response = "🎮 Гру розпочато. Рівень: 1. Досвід: 0.";
    } else if (cmd.includes("stop")) {
        response = "Гру зупинено. Статистику поточної сесії збережено.";
    } else if (cmd.includes("status")) {
        response = `Статус: online. Команд: ${stats.commands}. Гравців: ${stats.players}. Uptime: ${Math.floor((Date.now() - stats.uptime) / 60000)} хв.`;
    } else if (cmd.includes("parliament")) {
        const query = command.trim().replace(/parliament/i, "").trim();
        try {
            const parliamentResponse = await axios.post(
                PARLIAMENT_URL,
                { command: query || "допомога" },
                { timeout: 5000 },
            );
            response = `Відповідь парламенту: ${parliamentResponse.data?.response || "відповідь отримано"}`;
        } catch {
            response = "Не вдалося зв'язатися з локальним сервісом парламенту.";
        }
    } else if (cmd.includes("help")) {
        response = "Доступні команди: start, stop, status, protect, debt, parliament [запит], help.";
    } else {
        response = "Невідома команда. Надішліть help для перегляду доступних команд.";
    }

    return res.json({
        success: true,
        response,
        stats: {
            commands: stats.commands,
            players: stats.players,
        },
    });
});

if (require.main === module) {
    app.listen(PORT, HOST, () => {
        console.log(`CYBRA Game Bot listening at http://${HOST}:${PORT}`);
        console.log(`Parliament endpoint: ${PARLIAMENT_URL}`);
    });
}

module.exports = app;
module.exports.stats = stats;
