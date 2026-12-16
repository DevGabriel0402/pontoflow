import { format, differenceInMinutes } from "date-fns";

/** Converte "HH:mm" para minutos totais desde meia-noite */
export function horaParaMin(str) {
    if (!str) return null;
    const [h, m] = str.split(":").map(Number);
    if (isNaN(h) || isNaN(m)) return null;
    return h * 60 + m;
}

/** Formata minutos em "+Xh YYmin" ou "-Xh YYmin" */
export function formatarSaldo(totalMinutos) {
    const sinal = totalMinutos >= 0 ? "+" : "-";
    const abs = Math.abs(totalMinutos);
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    return `${sinal}${h}h${m.toString().padStart(2, "0")}min`;
}

/** Formata minutos positivos em "Xh YYmin" */
export function formatarDuracao(totalMinutos) {
    const abs = Math.abs(totalMinutos);
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    return `${h}h${m.toString().padStart(2, "0")}min`;
}

/** Converte minutos desde meia-noite para "HH:mm" */
export function minParaHora(totalMin) {
    const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMin)));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Reduz jornadas diárias de segunda a sexta com duração > 9h (ex: 07:00 às 17:00 -> 07:00 às 16:00)
 * para exatamente 9h (540 min, incluindo intervalo).
 */
export function reduzirJornadaPara40h(jornadas) {
    if (!jornadas) return { alterou: false, jornadas };
    const diasUteis = ["segunda", "terca", "quarta", "quinta", "sexta"];
    let alterou = false;

    if (jornadas.segunda || jornadas.domingo) {
        const nova = { ...jornadas };
        diasUteis.forEach((dia) => {
            const conf = nova[dia];
            if (conf?.ativo && conf.entrada && conf.saida) {
                const ini = horaParaMin(conf.entrada);
                const fim = horaParaMin(conf.saida);
                if (ini !== null && fim !== null && fim - ini > 540) {
                    nova[dia] = {
                        ...conf,
                        saida: minParaHora(ini + 540),
                    };
                    alterou = true;
                }
            }
        });
        return { alterou, jornadas: nova };
    }

    if (jornadas.entrada && jornadas.saida) {
        const ini = horaParaMin(jornadas.entrada);
        const fim = horaParaMin(jornadas.saida);
        if (ini !== null && fim !== null && fim - ini > 540) {
            return {
                alterou: true,
                jornadas: {
                    ...jornadas,
                    saida: minParaHora(ini + 540),
                },
            };
        }
    }

    return { alterou: false, jornadas };
}

/** Extrai número da carga horária semanal (suporta número ou string como "44 Horas", "40 Horas", "Livre") */
export function parseCargaHoraria(val) {
    if (val === null || val === undefined || val === "") return 44;
    if (typeof val === "number") return isNaN(val) ? 44 : val;
    const str = String(val).trim().toLowerCase();
    if (str === "livre") return 0;
    const num = parseInt(str, 10);
    return isNaN(num) ? 44 : num;
}

/** Resolve qual jornada e carga horária estavam vigentes em uma data YYYY-MM-DD */
export function resolverJornadaDoDia(jornadasAtual, cargaAtual, historicoJornadas, dataKey) {
    if (Array.isArray(historicoJornadas) && historicoJornadas.length > 0 && dataKey) {
        const ordenado = [...historicoJornadas]
            .filter(h => h && h.aPartirDe)
            .sort((a, b) => a.aPartirDe.localeCompare(b.aPartirDe));

        if (ordenado.length > 0) {
            let escolhida = ordenado[0];
            for (const item of ordenado) {
                if (item.aPartirDe <= dataKey) {
                    escolhida = item;
                } else {
                    break;
                }
            }
            return {
                jornadas: escolhida.jornadas || jornadasAtual,
                carga: parseCargaHoraria(escolhida.cargaHorariaSemanal ?? cargaAtual),
            };
        }
    }
    return {
        jornadas: jornadasAtual,
        carga: parseCargaHoraria(cargaAtual),
    };
}

/** Verifica se a Nova Jornada 40h (para colaboradores de 44h ou com jornada > 9h) está vigente em uma data YYYY-MM-DD */
export function isNovaJornada40hVigente(novaJornada40h, dataKey, cargaHorariaSemanal = 44, esperadoBaseMin = null) {
    if (!novaJornada40h?.ativa || !novaJornada40h?.dataVigencia || !dataKey) return false;
    if (dataKey < novaJornada40h.dataVigencia) return false;
    const carga = parseCargaHoraria(cargaHorariaSemanal);
    if (carga >= 44) return true;
    if (typeof esperadoBaseMin === "number" && esperadoBaseMin > 540) return true;
    return false;
}

/**
 * Para um único funcionário e lista de pontos, calcula o resumo diário.
 * Retorna array de { dataKey, data, minutosTrabalhados, minutosEsperados, diferenca, status }
 */
export function calcularResumoDiario(pontos, jornadas, diasAbonados = [], cargaHorariaSemanal = 44, periodoInicio = null, periodoFim = null, feriados = [], dataCriacao = null, acordosPorDia = {}, novaJornada40h = null, historicoJornadas = null) {
    // Array para mapear o .getDay() do JS para a nossa chave de jornadas
    const mapDias = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];

    const extrairEsperadoParaDia = (dataObj) => {
        const key = format(dataObj, "yyyy-MM-dd");
        if (feriados.includes(key)) return 0; // Feriado = esperado 0

        const { jornadas: jornadasDia, carga: cargaDia } = resolverJornadaDoDia(
            jornadas,
            cargaHorariaSemanal,
            historicoJornadas,
            key
        );

        const acordoDia = acordosPorDia && acordosPorDia[key];
        if (acordoDia && acordoDia.horaEntrada && acordoDia.horaSaida) {
            const isFDS = dataObj.getDay() === 0 || dataObj.getDay() === 6;
            // Se for fim de semana em um acordo de múltiplos dias, respeita a folga caso não haja jornada ativa no FDS
            let trabalhaNoFDS = false;
            if (isFDS && jornadasDia && (jornadasDia.segunda || jornadasDia.domingo)) {
                const jFds = jornadasDia[mapDias[dataObj.getDay()]];
                trabalhaNoFDS = !!(jFds && jFds.ativo);
            }
            if (!isFDS || acordoDia.diaUnico || trabalhaNoFDS) {
                const iniA = horaParaMin(acordoDia.horaEntrada);
                const fimA = horaParaMin(acordoDia.horaSaida);
                if (iniA !== null && fimA !== null) {
                    return Math.max(0, fimA - iniA);
                }
            }
        }

        if (!jornadasDia) return null; // Sem configuração nenhuma

        let jDia = null;

        // Verifica se é a estrutura nova { segunda: {...}, terca: {...} }
        if (jornadasDia.segunda || jornadasDia.domingo) {
            const index = dataObj.getDay();
            const diaStr = mapDias[index];
            jDia = jornadasDia[diaStr];
        } else if (jornadasDia.entrada && jornadasDia.saida) {
            // Estrutura Legada (uma única jornada genérica presumida de Seg a Sex)
            const isFDS = dataObj.getDay() === 0 || dataObj.getDay() === 6;
            jDia = isFDS ? { ativo: false } : { ...jornadasDia, ativo: true };
        }

        if (!jDia || !jDia.ativo) return 0; // Folga = esperado 0

        const ini = horaParaMin(jDia.entrada);
        const fim = horaParaMin(jDia.saida);
        if (ini === null || fim === null) return 0;

        const esperadoBase = Math.max(0, fim - ini);

        // Nova Jornada 40h: a partir da data de vigência, colaboradores de 44h (ou com jornada > 9h) passam a ter 9h (540 min) de segunda a sexta
        const diaSemanaIndex = dataObj.getDay();
        if (diaSemanaIndex >= 1 && diaSemanaIndex <= 5 && isNovaJornada40hVigente(novaJornada40h, key, cargaDia, esperadoBase)) {
            return 540;
        }

        return esperadoBase;
    };

    // Agrupa por data
    const grupos = {};
    pontos.forEach((p) => {
        let d;
        if (p.dataHoraOriginal) {
            d = new Date(p.dataHoraOriginal);
        } else {
            const ts = p.criadoEm;
            d = ts?.toDate ? ts.toDate() : new Date(ts);
        }
        if (isNaN(d.getTime())) return;

        const dataKey = format(d, "yyyy-MM-dd");
        if (!grupos[dataKey]) {
            grupos[dataKey] = { data: d, pontos: [] };
        }
        grupos[dataKey].pontos.push({ ...p, dateObj: d });
    });

    // Se houver um período definido, garante que TODOS os dias do período estejam no objeto 'grupos'
    if (periodoInicio && periodoFim) {
        let atual = new Date(`${periodoInicio}T12:00:00`);
        const fim = new Date(`${periodoFim}T12:00:00`);
        while (atual <= fim) {
            const key = format(atual, "yyyy-MM-dd");
            if (!grupos[key]) {
                grupos[key] = { data: new Date(atual), pontos: [] };
            }
            atual.setDate(atual.getDate() + 1);
        }
    }

    // Garante que mesmo os dias abonados (sem ponto batido) apareçam no resumo.
    const chavesAbono = Array.isArray(diasAbonados) ? diasAbonados : Object.keys(diasAbonados || {});
    chavesAbono.forEach((isoDate) => {
        if (!grupos[isoDate]) {
            const dLocal = new Date(`${isoDate}T12:00:00`);
            grupos[isoDate] = { data: dLocal, pontos: [] };
        }
    });

    return Object.entries(grupos).map(([dataKey, g]) => {
        const pts = g.pontos.sort((a, b) => a.dateObj - b.dateObj);
        
        const getMeta = (type) => {
            const p = pts.filter((p) => p.type === type).pop();
            if (!p) return null;
            return {
                time: p.dateObj,
                foiJustificado: p.origem === "JUSTIFICATIVA_APROVADA",
                geolocation: p.geolocation,
                distanciaRelativa: p.distanciaRelativa,
                dentroDoRaio: p.dentroDoRaio,
                ponto: p
            };
        };

        const entradaMeta = getMeta("ENTRADA");
        const saidaMeta = getMeta("SAIDA");

        const entrada = entradaMeta?.time;
        const saida = saidaMeta?.time;

        let minutosTrabalhados = 0;
        let status = "Incompleto";

        const hojeKey = format(new Date(), "yyyy-MM-dd");

        if (entrada && saida) {
            minutosTrabalhados = Math.max(0, differenceInMinutes(saida, entrada));
            status = "Ok";
        } else if (entrada && !saida) {
            if (feriados.includes(dataKey)) {
                status = "Feriado";
            } else if (dataKey < hojeKey) {
                status = "Falta";
            } else {
                status = "Sem Saída";
            }
        } else if (!entrada && !saida) {
            if (feriados.includes(dataKey)) status = "Feriado";
            else if (dataKey > hojeKey) status = "Futuro";
            else if (dataKey === hojeKey) status = "Hoje";
            else status = "Falta";
        }

        let minutosEsperadosDia = extrairEsperadoParaDia(g.data);

        if (Array.isArray(diasAbonados) && diasAbonados.includes(dataKey)) {
            minutosEsperadosDia = 0;
            status = "Abonado";
        } else if (diasAbonados && typeof diasAbonados === 'object' && diasAbonados[dataKey]) {
            minutosEsperadosDia = 0;
            status = diasAbonados[dataKey];
        }

        let diferenca = 0;
        const acordoDoDia = acordosPorDia && acordosPorDia[dataKey] ? acordosPorDia[dataKey] : null;
        if (saida && minutosEsperadosDia !== null) {
            diferenca = minutosTrabalhados - minutosEsperadosDia;
        } else if (!saida && (status === "Falta" || (status === "Sem Saída" && dataKey < hojeKey)) && minutosEsperadosDia > 0) {
            if (acordoDoDia) {
                diferenca = -minutosEsperadosDia;
            } else {
                // REGRA DE DESCONTO AUTOMÁTICO SOLICITADA PELO USUÁRIO:
                // 44h -> 9h (540 min) | 44h sob Nova Jornada 40h -> 8h (480 min)
                // 40h -> 8h (480 min)
                // 30h -> 5h40min (340 min)
                const { carga: cargaDoDia } = resolverJornadaDoDia(
                    jornadas,
                    cargaHorariaSemanal,
                    historicoJornadas,
                    dataKey
                );
                const cargaEfetiva = isNovaJornada40hVigente(novaJornada40h, dataKey, cargaDoDia) ? 40 : cargaDoDia;
                if (cargaEfetiva >= 44) diferenca = -540;
                else if (cargaEfetiva >= 40) diferenca = -480;
                else if (cargaEfetiva >= 30) diferenca = -340;
                else diferenca = -minutosEsperadosDia; // Fallback para outras cargas
            }
        }

        return {
            dataKey,
            data: g.data,
            minutosTrabalhados,
            minutosEsperados: minutosEsperadosDia,
            diferenca,
            status,
            acordo: acordoDoDia,
            ponto_indices: {
                entrada: entradaMeta,
                saida: saidaMeta
            },
            pontosOriginal: pts,
        };
    }).filter(d => {
        const hojeKey = format(new Date(), "yyyy-MM-dd");

        // 0. Filtrar pelo período selecionado
        if (periodoInicio && d.dataKey < periodoInicio) return false;
        if (periodoFim && d.dataKey > periodoFim) return false;

        // 1. Esconder dias anteriores à criação do funcionário (ou data de implantação como fallback)
        const inicioKey = dataCriacao ? format(dataCriacao, "yyyy-MM-dd") : "2026-02-27";
        if (d.dataKey < inicioKey) return false;

        // 2. Esconder dias futuros
        if (d.dataKey > hojeKey) return false;

        // 3. Esconder finais de semana ou folgas SEM ponto batido e SEM horas esperadas
        const temPonto = !!d.ponto_indices.entrada || !!d.ponto_indices.saida;
        const temEsperado = d.minutosEsperados > 0;
        
        // Verifica se o dia foi explicitamente abonado
        const foiAbonado = diasAbonados && typeof diasAbonados === 'object' ? !!diasAbonados[d.dataKey] : Array.isArray(diasAbonados) && diasAbonados.includes(d.dataKey);

        // Se não era pra trabalhar e não trabalhou, retira da lista
        // Exceção: se o dia foi abonado ou era um feriado global, queremos mostrar
        if (!temEsperado && !temPonto && !foiAbonado && d.status !== "Feriado") return false;

        return true;
    });
}

