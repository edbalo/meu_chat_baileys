/*

// Função matemática para calcular linha reta + margem
function calcularLinhaReta(lat1, lon1, lat2, lon2, fator) {
    const R = 6371; // Raio da Terra em KM
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    
    const distanciaDireta = R * c;
    return distanciaDireta * (fator || 1.30); // Aplica a margem de curvas
}

// Função para consultar API do Google Maps
async function calcularGoogleMaps(latOrigem, lonOrigem, latDestino, lonDestino) {
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
        throw new Error("Chave GOOGLE_MAPS_API_KEY não foi encontrada no arquivo .env");
    }

    const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${latOrigem},${lonOrigem}&destinations=${latDestino},${lonDestino}&mode=driving&key=${apiKey}`;
    const res = await fetch(url);
    const data = await res.json();

    if (data.status === 'OK' && data.rows[0]?.elements[0]?.status === 'OK') {
        const metros = data.rows[0].elements[0].distance.value;
        return metros / 1000;
    }
    throw new Error("Erro na resposta da API do Google Maps.");
}

// Função Principal que lê as regras vindas da Planilha
export async function processarFreteLocalizacao(latCliente, lonCliente, configsPlanilha, tabelaKm) {
    // Pega as configurações definidas na planilha
    const modo = configsPlanilha?.ModoMapa?.toUpperCase() || 'LINHA_RETA';
    const latLoja = parseFloat(configsPlanilha?.LatFarmacia) || -10.123456;
    const lonLoja = parseFloat(configsPlanilha?.LonFarmacia) || -40.123456;
    const fator = parseFloat(configsPlanilha?.FatorCorrecao) || 1.30;

    let distanciaKm = 0;

    // Se no Excel estiver selecionado GOOGLE_MAPS
    if (modo === 'GOOGLE_MAPS') {
        try {
            console.log("🗺️ Calculando rota via Google Maps API (definido na planilha)...");
            distanciaKm = await calcularGoogleMaps(latLoja, lonLoja, latCliente, lonCliente);
        } catch (err) {
            console.warn("⚠️ Google Maps falhou. Usando Linha Reta como contingência...", err.message);
            distanciaKm = calcularLinhaReta(latLoja, lonLoja, latCliente, lonCliente, fator);
        }
    } else {
        // Se no Excel estiver LINHA_RETA (Gratuito)
        console.log("📐 Calculando distância em Linha Reta + Margem (definido na planilha)...");
        distanciaKm = calcularLinhaReta(latLoja, lonLoja, latCliente, lonCliente, fator);
    }

    distanciaKm = parseFloat(distanciaKm.toFixed(2));
    let taxaEncontrada = null;

    // Procura a taxa correspondente na tabela de KM da planilha
    if (tabelaKm && Array.isArray(tabelaKm)) {
        for (const linha of tabelaKm) {
            if (distanciaKm <= parseFloat(linha.MaxKM)) {
                taxaEncontrada = parseFloat(linha.Taxa);
                break;
            }
        }
    }

    return {
        distanciaKm,
        taxaEncontrada,
        modoUsado: modo
    };
}

*/
function calcularLinhaReta(lat1, lon1, lat2, lon2, fator) {
    const R = 6371; // Raio da Terra em KM
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    
    const distanciaDireta = R * c;
    return distanciaDireta * (parseFloat(fator) || 1.30);
}

async function calcularGoogleMaps(latOrigem, lonOrigem, latDestino, lonDestino) {
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
        throw new Error("Chave GOOGLE_MAPS_API_KEY não informada no arquivo .env");
    }

    const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${latOrigem},${lonOrigem}&destinations=${latDestino},${lonDestino}&mode=driving&key=${apiKey}`;
    const res = await fetch(url);
    const data = await res.json();

    if (data.status === 'OK' && data.rows[0]?.elements[0]?.status === 'OK') {
        const metros = data.rows[0].elements[0].distance.value;
        return metros / 1000;
    }
    throw new Error("Erro na API do Google Maps.");
}

export async function processarFreteLocalizacao(latCliente, lonCliente, configsPlanilha, tabelaKm) {
    const modo = String(configsPlanilha?.ModoMapa || 'LINHA_RETA').trim().toUpperCase();
    
    // Tratamento de coordenadas da loja
    const latLojaText = String(configsPlanilha?.LatFarmacia || '-9.4502517').replace(',', '.');
    const lonLojaText = String(configsPlanilha?.LonFarmacia || '-40.4976936').replace(',', '.');
    
    const latLoja = parseFloat(latLojaText);
    const lonLoja = parseFloat(lonLojaText);
    const fator = parseFloat(String(configsPlanilha?.FatorCorrecao || '1.30').replace(',', '.'));

    console.log(`🏥 Coordenadas da Loja: Lat ${latLoja}, Long ${lonLoja}`);
    console.log(`📱 Coordenadas do Cliente: Lat ${latCliente}, Long ${lonCliente}`);

    let distanciaKm = 0;

    if (modo === 'GOOGLE_MAPS') {
        try {
            console.log("🗺️ Calculando rota via Google Maps API...");
            distanciaKm = await calcularGoogleMaps(latLoja, lonLoja, latCliente, lonCliente);
        } catch (err) {
            console.warn("⚠️ Google Maps falhou. Usando Linha Reta como contingência...", err.message);
            distanciaKm = calcularLinhaReta(latLoja, lonLoja, latCliente, lonCliente, fator);
        }
    } else {
        console.log("📐 Calculando distância em Linha Reta + Margem...");
        distanciaKm = calcularLinhaReta(latLoja, lonLoja, latCliente, lonCliente, fator);
    }

    distanciaKm = parseFloat(distanciaKm.toFixed(3)); // Mantém precisão de metros
    console.log(`📏 Distância Final Calculada: ${distanciaKm} KM`);

    let taxaEncontrada = null;

    // Procura a faixa correspondente na tabela "De_KM até Ate_KM"
    if (tabelaKm && Array.isArray(tabelaKm)) {
        for (const linha of tabelaKm) {
            // Converte valores para número aceitando vírgula ou ponto do Excel
            const deKm = parseFloat(String(linha.De_KM || linha.de_km || 0).replace(',', '.'));
            const ateKm = parseFloat(String(linha.Ate_KM || linha.ate_km || 0).replace(',', '.'));
            const taxa = parseFloat(String(linha.Taxa || linha.taxa || 0).replace(',', '.'));

            // Verifica se a distância do cliente se encaixa exatamente NESTA faixa
            if (distanciaKm >= deKm && distanciaKm <= ateKm) {
                taxaEncontrada = taxa;
                console.log(`🎯 Encaixou na faixa: De ${deKm} a ${ateKm} km -> Taxa: R$ ${taxa}`);
                break;
            }
        }
    }

    return {
        distanciaKm,
        taxaEncontrada,
        modoUsado: modo
    };
}