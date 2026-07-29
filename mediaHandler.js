import fs from 'fs';

/**
 * Converte um arquivo local para o formato Base64 esperado pelo Gemini
 * @param {string} filePath - Caminho do arquivo salvo localmente
 * @param {string} mimeType - Tipo do arquivo (ex: 'audio/ogg', 'image/jpeg', 'application/pdf')
 */
export function fileToGenerativePart(filePath, mimeType) {
    return {
        inlineData: {
            data: Buffer.from(fs.readFileSync(filePath)).toString("base64"),
            mimeType
        },
    };
}