/*
import XLSX from 'xlsx';

export function carregarConfiguracoes() {
    try {
        // Lê o arquivo Excel
        const workbook = XLSX.readFile('./config.xlsx');

        // Lê a aba 'Geral'
        const abaGeral = workbook.Sheets['Geral'];
        const dadosGeral = XLSX.utils.sheet_to_json(abaGeral);

        // Lê a aba 'Frete'
        const abaFrete = workbook.Sheets['Frete'];
        const dadosFrete = XLSX.utils.sheet_to_json(abaFrete);

        // Formata os dados gerais em texto
        let contextoConfig = "=== INFORMAÇÕES DO ESTABELECIMENTO ===\n";
        dadosGeral.forEach(row => {
            contextoConfig += `- ${row.Chave}: ${row.Valor}\n`;
        });

        // Formata a tabela de frete em texto
        contextoConfig += "\n=== TABELA DE TAXA DE ENTREGA POR BAIRRO ===\n";
        dadosFrete.forEach(row => {
            contextoConfig += `- Bairro: ${row.Bairro} | Distância Aprox: ${row.DistanciaKm}km | Taxa: R$ ${parseFloat(row.Taxa).toFixed(2)}\n`;
        });

        return contextoConfig;
    } catch (error) {
        console.error("Erro ao ler o arquivo config.xlsx:", error.message);
        throw error;
    }
}
*/

import XLSX from 'xlsx';

export function carregarDadosCompletos() {
    try {
        const workbook = XLSX.readFile('./config.xlsx');
        
        // 1. Lê a aba principal de texto/dados para o Gemini
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const textoDados = XLSX.utils.sheet_to_txt(sheet);

        // 2. Lê a aba "Configuracoes" (se existir)
        let configuracoesMap = {};
        if (workbook.SheetNames.includes('Configuracoes')) {
            const sheetConfig = workbook.Sheets['Configuracoes'];
            const jsonConfig = XLSX.utils.sheet_to_json(sheetConfig);
            // Transforma a tabela em um objeto simples { Parametro: Valor }
            jsonConfig.forEach(row => {
                if (row.Parametro && row.Valor !== undefined) {
                    configuracoesMap[row.Parametro.trim()] = row.Valor;
                }
            });
        }

        // 3. Lê a aba "FreteKm" (se existir)
        let tabelaFreteKm = [];
        if (workbook.SheetNames.includes('FreteKm')) {
            const sheetFrete = workbook.Sheets['FreteKm'];
            tabelaFreteKm = XLSX.utils.sheet_to_json(sheetFrete);
        }

        return {
            textoParaGemini: textoDados,
            configuracoes: configuracoesMap,
            tabelaFreteKm: tabelaFreteKm
        };
    } catch (error) {
        console.error("⚠️ Erro ao ler planilha config.xlsx:", error.message);
        return { textoParaGemini: "", configuracoes: {}, tabelaFreteKm: [] };
    }
}

