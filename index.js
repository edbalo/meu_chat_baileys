
import makeWASocket, { 
    useMultiFileAuthState, 
    downloadMediaMessage,
    DisconnectReason 
} from '@whiskeysockets/baileys';
import qrcodeTerminal from 'qrcode-terminal';
import QRCode from 'qrcode';
import { GoogleGenAI } from '@google/genai';
import pino from 'pino';
import 'dotenv/config';

import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

import { carregarDadosCompletos } from './excelReader.js';
import { processarFreteLocalizacao } from './geolocalizacao.js';
import { exec } from 'child_process';

// Armazena as mensagens acumuladas e os timers por cliente
const filasMensagens = new Map(); // chatJid -> array de partes
const timersMensagens = new Map(); // chatJid -> setTimeout ID

// Tempo de espera em milissegundos (ex: 8000 = 8 segundos)
const TEMPO_ESPERA_DEBOUNCE = 8000;


//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
async function processarFilaDoCliente(chatJid, sock, ultimaMsg, logger) {
    const partesAcumuladas = filasMensagens.get(chatJid) || [];
    
    // Limpa a fila e os timers do Map
    filasMensagens.delete(chatJid);
    timersMensagens.delete(chatJid);

    if (partesAcumuladas.length === 0) return;

    notificarPainel('info', `📩 Processando bloco de mensagens acumuladas de: ${chatJid}`);

    try {
        const dadosExcel = carregarDadosCompletos();

        const systemInstruction = `
            Você é o assistente virtual de triagem da Bahia Pharma.
            Seu tom de voz deve ser amigável, educado e EXTREMAMENTE BREVE (máximo de 25 palavras por resposta).

            REGRAS RÍGIDAS DE COMUNICAÇÃO:
            - NUNCA prometa prazos ou atendimento rápido. É PROIBIDO usar palavras como "imediatamente", "agora mesmo", "em instantes" ou "já já".
            - NUNCA dê conselhos médicos, diagnósticos ou análises de sentimentos.
            - Se for o PRIMEIRO CONTATO, inicie apenas com uma saudação simples ("Olá, boa tarde!", "Bom dia!"), conforme o horario:${dataHora} e não conforme o cliente.
            - Em áudios ou mensagens sobre remédios/sintomas/receitas, use uma resposta direta, sem expressar análise de sentimentos.
            - Hora e data de hoje: ${dataHora}. Verifique o fechamento da farmácia na planilha. Qualquer cliente que perguntar algo fora do horário de
             funcionamento responda educadamente que está fechado e reabriremos no dia seguinte.
            

            DADOS DA FARMÁCIA:
            ${dadosExcel.textoParaGemini}

            REGRAS DE DECISÃO E TRANSFERÊNCIA:
            1. DÚVIDAS SIMPLES (Horários, endereço, formas de pagamento, serviços):
               - Responda diretamente e sem enrolação.
               - NUNCA envie a ficha ---FICHA_CLIENTE--- para dúvidas simples.

            2. SINTOMAS, ÁUDIOS, FOTOS DE RECEITA OU INDICAÇÃO DE REMÉDIOS:
               - Responda confirmando o recebimento da mensagem e que encaminhou para o balcão. Peça para aguardar que iremos atender.
               - OBRIGATORIAMENTE adicione a ficha ---FICHA_CLIENTE--- no FINAL da resposta.

            3. PEDIDOS DE ENTREGA / RETIRADA OU SOLICITAÇÃO DE HUMANO:
               - Colete os dados necessários.
               - Ao concluir a triagem, adicione a ficha ---FICHA_CLIENTE--- no FINAL da resposta.

            FORMATO OBRIGATÓRIO DA FICHA (Ao transferir para o balcão):
            ---FICHA_CLIENTE---
            TIPO: [Indicação Médica / Receita / Entrega / Retirada / Atendimento Humano]
            PEDIDO: [Resumo neutro do sintoma, receita ou produtos]
            ENDERECO_FRETE: [Endereço/Bairro + Taxa se houver, ou 'Não informado']
            MOTIVO_TRANSFERENCIA: [Ex: Áudio recebido / Cotação de receita / Solicitação de humano]
            ---FIM_FICHA---
            `;

        if (!chatsAtivos.has(chatJid)) {
            const chatSession = ai.chats.create({
                model: 'gemini-3.0-flash',
                config: {
                    systemInstruction: systemInstruction,
                    temperature: 0.1
                }
            });
            chatsAtivos.set(chatJid, chatSession);
        }

        const chatSession = chatsAtivos.get(chatJid);

        // Envia o array com TODAS as mensagens acumuladas no período
        const response = await chatSession.sendMessage({
            message: partesAcumuladas
        });

        let respostaBot = response.text;
        const pediuHumano = partesAcumuladas.some(p => 
            p.text && /atendente|humano|balcao|balcão|falar com pessoa/i.test(p.text)
        );

        if (respostaBot.includes('---FICHA_CLIENTE---') || pediuHumano) {
            let fichaDados = {
                cliente: chatJid,
                tipo: 'Atendimento Geral',
                pedido: 'Ver histórico',
                endereco: 'Não informado',
                motivo: pediuHumano ? 'Cliente pediu atendimento humano' : 'Triagem concluída'
            };

            if (respostaBot.includes('---FICHA_CLIENTE---')) {
                const blocoFicha = respostaBot.split('---FICHA_CLIENTE---')[1].split('---FIM_FICHA---')[0];
                
                const tipoMatch = blocoFicha.match(/TIPO:\s*(.*)/);
                const pedidoMatch = blocoFicha.match(/PEDIDO:\s*(.*)/);
                const endMatch = blocoFicha.match(/ENDERECO_FRETE:\s*(.*)/);
                const motivoMatch = blocoFicha.match(/MOTIVO_TRANSFERENCIA:\s*(.*)/);

                if (tipoMatch) fichaDados.tipo = tipoMatch[1].trim();
                if (pedidoMatch) fichaDados.pedido = pedidoMatch[1].trim();
                if (endMatch) fichaDados.endereco = endMatch[1].trim();
                if (motivoMatch) fichaDados.motivo = motivoMatch[1].trim();

                respostaBot = respostaBot.split('---FICHA_CLIENTE---')[0].trim();
            }

            clientesModoHumano.add(chatJid);

            io.emit('novo_chamado_humano', fichaDados);
            notificarPainel('humano', `🚨 ATENDIMENTO TRANSFERIDO PARA O BALCÃO: ${chatJid}`);
        }

        const respostaFinal = `${PREFIXO_BOT} ${respostaBot}`;

        await sock.sendMessage(chatJid, { text: respostaFinal }, { quoted: ultimaMsg });
        notificarPainel('sucesso', `✅ Resposta enviada para ${chatJid}`);

    } catch (err) {
        console.error("❌ Erro:", err);
        if (err.status === 429 || err.message?.includes('quota')) {
            notificarPainel('erro', '⚠️ COTA DO GEMINI EXCEDIDA!');
        }
        await sock.sendMessage(chatJid, { 
            text: `${PREFIXO_BOT} Desculpe, ocorreu um erro ao processar sua solicitação.` 
        });
    }
}

//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////


const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const server = createServer(app);
const io = new Server(server);

const dataHora = new Date().toLocaleString('pt-BR', {

  timeZone: 'America/Sao_Paulo'
});

app.use(express.static(join(__dirname, 'public')));

//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////


// CONFIGURAÇÃO DE AMBIENTE:
// true  = Bot só responde você (Mensagens enviadas do seu próprio celular)
// false = Bot responde apenas CLIENTES (Ignora mensagens que você enviar)
const MODO_AUTO_TESTE = true; 



//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////



const chatsAtivos = new Map();
const clientesModoHumano = new Set(); 

let tentativasReconexao = 0;

function notificarPainel(tipo, mensagem, detalhes = null) {
    const hora = new Date().toLocaleTimeString('pt-BR');
    console.log(`[${hora}] [${tipo.toUpperCase()}] ${mensagem}`);
    
    io.emit('novo_log', {
        horario: hora,
        tipo: tipo,
        mensagem: mensagem,
        detalhes: detalhes
    });
}

io.on('connection', (socket) => {
    notificarPainel('info', '🖥️ Painel da farmácia conectado.');

    socket.on('liberar_bot', (chatJid) => {
        clientesModoHumano.delete(chatJid);
        chatsAtivos.delete(chatJid);
        notificarPainel('sucesso', `🤖 Bot reativado para o cliente: ${chatJid}`);
    });
});

const PREFIXO_BOT = '🤖'; 
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function connectToWhatsApp() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');
    const logger = pino({ level: 'silent' });

    const sock = makeWASocket({
        auth: state,
        logger: logger,
        printQRInTerminal: true,
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;
        
        if (qr) {
            notificarPainel('info', '📱 Gerando QR Code...');
            qrcodeTerminal.generate(qr, { small: true });
            try {
                const qrImageUrl = await QRCode.toDataURL(qr);
                io.emit('qr_code', qrImageUrl);
            } catch (err) {
                console.error('Erro no QR Code:', err);
            }
        }

        if (connection === 'close') {
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            const deveReconectar = statusCode !== DisconnectReason.loggedOut;

            if (deveReconectar) {
                tentativasReconexao++;
                const tempoEspera = Math.min(tentativasReconexao * 5000, 30000);

                notificarPainel(
                    'erro', 
                    `🔴 Conexão fechada. Reconectando em ${tempoEspera / 1000}s... (Tentativa ${tentativasReconexao})`
                );

                setTimeout(() => {
                    connectToWhatsApp();
                }, tempoEspera);

            } else {
                notificarPainel('erro', '❌ Sessão encerrada/desconectada no celular. Escaneie o QR Code novamente.');
            }

        } else if (connection === 'open') {
            tentativasReconexao = 0;
            notificarPainel('sucesso', `✅ Conectado ao WhatsApp! (Modo Auto-Teste: ${MODO_AUTO_TESTE ? 'ATIVADO' : 'DESATIVADO'})`);
            io.emit('qr_limpar');
        }
    });

sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
        if (!msg.message) continue;

        const chatJid = msg.key.remoteJid;
        if (chatJid.endsWith('@g.us')) continue; // Ignora grupos

        // 1. FILTRO DE AUTO-TESTE X PRODUÇÃO
        if (MODO_AUTO_TESTE) {
            if (!msg.key.fromMe) continue;
        } else {
            if (msg.key.fromMe) continue;
        }

        // 2. REGRA DO MODO HUMANO
        if (clientesModoHumano.has(chatJid)) {
            console.log(`⏸️ Bot pausado para ${chatJid} (Em atendimento humano).`);
            continue;
        }

        const content = msg.message?.viewOnceMessage?.message ||
                        msg.message?.ephemeralMessage?.message ||
                        msg.message;

        const textoMensagem = content?.conversation || 
                              content?.extendedTextMessage?.text || 
                              content?.imageMessage?.caption || 
                              content?.documentMessage?.caption || "";

        // Ignoira mensagens geradas pelo próprio bot
        if (textoMensagem.startsWith(PREFIXO_BOT)) continue;

        const ehImagem = !!content?.imageMessage;
        const ehAudio = !!content?.audioMessage;
        const ehDocumento = !!content?.documentMessage;
        const ehLocalizacao = !!content?.locationMessage;

        if (!textoMensagem.trim() && !ehImagem && !ehAudio && !ehDocumento && !ehLocalizacao) continue;

        // Extrai/prepara o conteúdo da mensagem atual
        let parteAtual = null;

        if (ehLocalizacao) {
            const latCliente = content.locationMessage.degreesLatitude;
            const lonCliente = content.locationMessage.degreesLongitude;
            const dadosExcel = carregarDadosCompletos();

            const frete = await processarFreteLocalizacao(
                latCliente, lonCliente, 
                dadosExcel.configuracoes, dadosExcel.tabelaFreteKm
            );

            let infoFrete = `[SISTEMA DE FRETE AUTOMAÇÃO]: Localização enviada.\n- Distância: ${frete.distanciaKm} KM\n`;
            infoFrete += frete.taxaEncontrada !== null 
                ? `- Taxa: R$ ${frete.taxaEncontrada.toFixed(2)}`
                : `- Distância excede tabela. Verificar no balcão.`;
            
            parteAtual = { text: infoFrete };

        } else if (ehImagem || ehAudio || ehDocumento) {
            const buffer = await downloadMediaMessage(
                msg, 'buffer', {}, { logger: logger, reuploadRequest: sock.updateMediaMessage }
            );

            let mimeType = 'image/jpeg';
            if (ehAudio) mimeType = 'audio/ogg; codecs=opus';
            if (ehDocumento) mimeType = content.documentMessage.mimetype || 'application/pdf';

            parteAtual = [
                { inlineData: { data: buffer.toString('base64'), mimeType: mimeType } }
            ];
            if (textoMensagem.trim()) parteAtual.push({ text: textoMensagem.trim() });

        } else if (textoMensagem.trim()) {
            parteAtual = { text: textoMensagem.trim() };
        }

        // ACUMULA A PARTE NA FILA DO CLIENTE
        if (!filasMensagens.has(chatJid)) {
            filasMensagens.set(chatJid, []);
        }

        if (Array.isArray(parteAtual)) {
            filasMensagens.get(chatJid).push(...parteAtual);
        } else if (parteAtual) {
            filasMensagens.get(chatJid).push(parteAtual);
        }

        // REINICIA O TIMER (DEBOUNCE)
        if (timersMensagens.has(chatJid)) {
            clearTimeout(timersMensagens.get(chatJid));
        }

        notificarPainel('info', `⏳ Aguardando cliente terminar de digitar (${chatJid})...`);

        // Dispara o processamento apenas quando o tempo limite expirar sem novas mensagens
        const timerId = setTimeout(() => {
            processarFilaDoCliente(chatJid, sock, msg, logger);
        }, TEMPO_ESPERA_DEBOUNCE);

        timersMensagens.set(chatJid, timerId);
    }
});
}

server.listen(3000, () => {
    const url = 'http://localhost:3000';
    notificarPainel('sucesso', `🚀 Painel da Farmácia rodando em: ${url}`);
    
    // Comando para abrir o navegador de acordo com o sistema operacional
   /* const startCommand = process.platform === 'win32' 
        ? `start ${url}` 
        : process.platform === 'darwin' 
        ? `open ${url}` 
        : `xdg-open ${url}`;
    
    exec(startCommand, (err) => {
        if (err) {
            console.error('Erro ao tentar abrir o navegador automaticamente:', err);
        }
    });
    */
    connectToWhatsApp();
});


