import React, { useMemo, useState } from "react";
import styled from "styled-components";
import {
  FiAlertCircle,
  FiBell,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiSearch,
  FiUser,
  FiUsers,
  FiSend,
  FiPrinter
} from "react-icons/fi";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { ptBR } from "date-fns/locale";
import { addDoc, collection, doc, serverTimestamp, writeBatch } from "firebase/firestore";
import { toast } from "react-hot-toast";
import { db } from "../../services/firebase";
import { useAuth } from "../../contexts/AuthContexto";
import { useConfig } from "../../contexts/ConfigContexto";
import { calcularResumoDiario } from "../../utils/pontoUtils";
import { MOTIVOS_JUSTIFICATIVA } from "../colaborador/ModalJustificativa";
import SeletorAcordeao from "../SeletorAcordeao";

const MESES_NOMES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
];

const getMotivoLabel = (motivoValue) => {
  const m = MOTIVOS_JUSTIFICATIVA.find((opt) => opt.value === motivoValue);
  return m ? m.label : "Justificado";
};

export default function PainelFaltasNaoJustificadas({ funcionarios = [], pontos = [], bancoHoras = [] }) {
  const { perfil } = useAuth();
  const { config, nomePainel } = useConfig();

  const [colaboradorSelecionado, setColaboradorSelecionado] = useState("");
  const [buscaTexto, setBuscaTexto] = useState("");
  const [mesFiltro, setMesFiltro] = useState("TODOS"); // "TODOS" ou "YYYY-MM"
  const [enviandoId, setEnviandoId] = useState(null);

  // Colaboradores ativos ordenados de A-Z
  const colaboradoresOrdenados = useMemo(() => {
    return (funcionarios || [])
      .filter((f) => f && f.role !== "admin" && f.ativo !== false)
      .sort((a, b) => (a.nome || "").localeCompare(b.nome || "", "pt-BR", { sensitivity: "base" }));
  }, [funcionarios]);

  const opcoesColaboradores = useMemo(() => {
    return [
      { value: "", label: "Todos os colaboradores" },
      ...colaboradoresOrdenados.map((f) => ({ value: f.id, label: f.nome || f.email }))
    ];
  }, [colaboradoresOrdenados]);

  // Opções de meses (últimos 12 meses + Todos)
  const opcoesMeses = useMemo(() => {
    const hoje = new Date();
    const lista = [{ value: "TODOS", label: "Todos os meses" }];
    for (let i = 0; i < 12; i++) {
      const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
      const val = format(d, "yyyy-MM");
      const label = `${MESES_NOMES[d.getMonth()]} / ${d.getFullYear()}`;
      lista.push({ value: val, label });
    }
    return lista;
  }, []);

  // Calcula todas as faltas não justificadas por colaborador
  const faltasPorColaborador = useMemo(() => {
    const hoje = new Date();
    const hojeKey = format(hoje, "yyyy-MM-dd");
    const feriados = config?.feriados || [];

    let periodoInicioFiltro = null;
    let periodoFimFiltro = hojeKey;

    if (mesFiltro !== "TODOS") {
      const [anoStr, mesStr] = mesFiltro.split("-");
      const dataBase = new Date(Number(anoStr), Number(mesStr) - 1, 1);
      periodoInicioFiltro = format(startOfMonth(dataBase), "yyyy-MM-dd");
      const fimMesKey = format(endOfMonth(dataBase), "yyyy-MM-dd");
      periodoFimFiltro = fimMesKey < hojeKey ? fimMesKey : hojeKey;
    }

    const termo = buscaTexto.trim().toLowerCase();

    const funcsFiltrados = colaboradoresOrdenados.filter((f) => {
      if (colaboradorSelecionado && f.id !== colaboradorSelecionado) return false;
      if (termo && !(f.nome || "").toLowerCase().includes(termo)) return false;
      return true;
    });

    return funcsFiltrados
      .map((func) => {
        const pontosUser = (pontos || []).filter((p) => p.userId === func.id);

        const dZerado = func.bancoHorasZeradoEm?.toDate
          ? func.bancoHorasZeradoEm.toDate()
          : (func.bancoHorasZeradoEm ? new Date(func.bancoHorasZeradoEm) : null);

        const dataCriacao =
          dZerado ||
          (func.criadoEm?.toDate
            ? func.criadoEm.toDate()
            : (func.criadoEm ? new Date(func.criadoEm) : new Date("2026-02-27T12:00:00")));

        const lancamentosValidos = (bancoHoras || []).filter((l) => {
          if (l.userId !== func.id) return false;
          if (!dZerado) return true;
          const dLanc = l.criadoEm?.toDate
            ? l.criadoEm.toDate()
            : (l.dataReferencia ? new Date(`${l.dataReferencia}T12:00:00`) : null);
          if (dLanc && dLanc < dZerado) return false;
          return true;
        });

        const abonosFunc = {};
        lancamentosValidos
          .filter(
            (l) =>
              (l.origem === "JUSTIFICATIVA_APROVADA" && (
                (l.minutos === 0 && l.descricao?.includes("Abono de Falta")) ||
                l.motivo === "FOLGA_COMPENSATORIA"
              )) ||
              l.origem === "ABONO_MANUAL"
          )
          .forEach((l) => {
            let dataKey = null;
            if ((l.origem === "ABONO_MANUAL" || l.motivo === "FOLGA_COMPENSATORIA") && l.dataReferencia) {
              dataKey = l.dataReferencia;
            } else {
              const match = l.descricao?.match(/(\d{2})\/(\d{2})\/(\d{4})/);
              if (match) {
                dataKey = `${match[3]}-${match[2]}-${match[1]}`;
              }
            }
            if (dataKey) {
              abonosFunc[dataKey] = l.motivo ? getMotivoLabel(l.motivo) : "Justificado";
            }
          });

        const acordosFunc = {};
        (config?.ausencias || []).forEach((aus) => {
          if (aus.userId === func.id || !aus.userId) {
            try {
              const d = new Date(`${aus.dataInicio}T12:00:00`);
              const f = new Date(`${aus.dataFim}T12:00:00`);
              while (d <= f) {
                const key = format(d, "yyyy-MM-dd");
                if (aus.tipo === "ACORDO") {
                  acordosFunc[key] = {
                    horaEntrada: aus.horaEntrada,
                    horaSaida: aus.horaSaida,
                    motivo: aus.motivo || "",
                    diaUnico: aus.dataInicio === aus.dataFim
                  };
                } else {
                  abonosFunc[key] =
                    aus.motivo ||
                    (aus.tipo === "FERIAS"
                      ? "Férias"
                      : aus.tipo === "RECESSO"
                      ? "Recesso"
                      : aus.tipo === "FERIADO"
                      ? "Feriado"
                      : "Abonado");
                }
                d.setDate(d.getDate() + 1);
              }
            } catch (e) {
              console.error("Erro ao processar ausência:", e);
            }
          }
        });

        const inicioCalculo = periodoInicioFiltro || format(dataCriacao, "yyyy-MM-dd");

        const resumo = calcularResumoDiario(
          pontosUser,
          func.jornadas || func.jornada,
          abonosFunc,
          func.cargaHorariaSemanal,
          inicioCalculo,
          periodoFimFiltro,
          feriados,
          dataCriacao,
          acordosFunc,
          config?.regras?.novaJornada40h,
          func.historicoJornadas
        );

        const faltas = resumo
          .filter((d) => d.status === "Falta" || d.status === "Incompleto")
          .sort((a, b) => b.dataKey.localeCompare(a.dataKey));

        return {
          func,
          faltas
        };
      })
      .filter((grupo) => grupo.faltas.length > 0);
  }, [colaboradoresOrdenados, colaboradorSelecionado, buscaTexto, mesFiltro, pontos, bancoHoras, config]);

  const totalFaltas = useMemo(() => {
    return faltasPorColaborador.reduce((acc, g) => acc + g.faltas.length, 0);
  }, [faltasPorColaborador]);

  // Enviar alerta de todas as faltas de um colaborador
  const handleAlertarColaborador = async (func, faltas) => {
    if (!faltas || faltas.length === 0) return;
    const companyId = func.companyId || perfil?.companyId;
    if (!companyId || companyId === "default") {
      toast.error("Vínculo de empresa inválido. Sincronize seus dados.");
      return;
    }

    setEnviandoId(`func-${func.id}`);
    try {
      const datasFormatadas = faltas
        .slice(0, 15)
        .map((f) => {
          const dt = format(f.data, "dd/MM/yyyy");
          const detalhe = f.ponto_indices?.entrada && !f.ponto_indices?.saida ? " (sem saída)" : "";
          return `• ${dt}${detalhe}`;
        })
        .join("\n");

      const resto = faltas.length > 15 ? `\n... e mais ${faltas.length - 15} dia(s).` : "";

      const mensagem =
        faltas.length === 1
          ? `Identificamos 1 falta não justificada em seu registro de ponto:\n\n${datasFormatadas}\n\nPor favor, acesse o aplicativo e envie a justificativa correspondente.`
          : `Identificamos ${faltas.length} faltas não justificadas em seu registro de ponto:\n\n${datasFormatadas}${resto}\n\nPor favor, acesse o aplicativo e envie as justificativas pendentes o quanto antes.`;

      await addDoc(collection(db, "notificacoes"), {
        userId: func.id,
        userName: func.nome || "Colaborador",
        companyId,
        tipo: "comunicado_admin",
        tipoAlerta: "URGENTE",
        titulo:
          faltas.length === 1
            ? "Falta não justificada pendente"
            : `${faltas.length} faltas não justificadas pendentes`,
        mensagem,
        abrirComoModal: true,
        lida: false,
        criadoPor: perfil?.uid || "",
        criadoPorNome: perfil?.nome || "Administração",
        data: serverTimestamp()
      });

      toast.success(`Alerta enviado para ${func.nome} (${faltas.length} falta${faltas.length > 1 ? "s" : ""})!`);
    } catch (err) {
      console.error("Erro ao alertar colaborador:", err);
      toast.error("Erro ao enviar alerta de faltas.");
    } finally {
      setEnviandoId(null);
    }
  };

  // Enviar alerta para um dia específico
  const handleAlertarDia = async (func, dia) => {
    const companyId = func.companyId || perfil?.companyId;
    if (!companyId || companyId === "default") {
      toast.error("Vínculo de empresa inválido. Sincronize seus dados.");
      return;
    }

    const key = `dia-${func.id}-${dia.dataKey}`;
    setEnviandoId(key);
    try {
      const dt = format(dia.data, "dd/MM/yyyy");
      const semSaida = !!dia.ponto_indices?.entrada && !dia.ponto_indices?.saida;
      const mensagem = semSaida
        ? `Você possui um registro incompleto (sem saída) no dia ${dt}. Por favor, envie a justificativa pelo aplicativo.`
        : `Você possui uma falta não justificada registrada no dia ${dt}. Por favor, envie a justificativa correspondente pelo aplicativo.`;

      await addDoc(collection(db, "notificacoes"), {
        userId: func.id,
        userName: func.nome || "Colaborador",
        companyId,
        tipo: "comunicado_admin",
        tipoAlerta: "LEMBRETE",
        titulo: `Pendência de ponto — ${dt}`,
        mensagem,
        diaReferencia: dia.dataKey,
        abrirComoModal: true,
        lida: false,
        criadoPor: perfil?.uid || "",
        criadoPorNome: perfil?.nome || "Administração",
        data: serverTimestamp()
      });

      toast.success(`Alerta do dia ${dt} enviado para ${func.nome}!`);
    } catch (err) {
      console.error("Erro ao alertar falta do dia:", err);
      toast.error("Erro ao enviar alerta.");
    } finally {
      setEnviandoId(null);
    }
  };

  // Enviar alerta em lote para todos os colaboradores filtrados com faltas
  const handleAlertarTodosFiltrados = async () => {
    if (faltasPorColaborador.length === 0) return;
    const companyIdPadrao = perfil?.companyId;
    if (!companyIdPadrao || companyIdPadrao === "default") {
      toast.error("Vínculo de empresa inválido. Sincronize seus dados.");
      return;
    }

    setEnviandoId("TODOS");
    try {
      const chunkSize = 400;
      for (let i = 0; i < faltasPorColaborador.length; i += chunkSize) {
        const chunk = faltasPorColaborador.slice(i, i + chunkSize);
        const batch = writeBatch(db);

        chunk.forEach(({ func, faltas }) => {
          const datasFormatadas = faltas
            .slice(0, 15)
            .map((f) => {
              const dt = format(f.data, "dd/MM/yyyy");
              const detalhe = f.ponto_indices?.entrada && !f.ponto_indices?.saida ? " (sem saída)" : "";
              return `• ${dt}${detalhe}`;
            })
            .join("\n");
          const resto = faltas.length > 15 ? `\n... e mais ${faltas.length - 15} dia(s).` : "";

          const mensagem =
            faltas.length === 1
              ? `Identificamos 1 falta não justificada em seu registro de ponto:\n\n${datasFormatadas}\n\nPor favor, acesse o aplicativo e envie a justificativa correspondente.`
              : `Identificamos ${faltas.length} faltas não justificadas em seu registro de ponto:\n\n${datasFormatadas}${resto}\n\nPor favor, acesse o aplicativo e envie as justificativas pendentes o quanto antes.`;

          const notifRef = doc(collection(db, "notificacoes"));
          batch.set(notifRef, {
            userId: func.id,
            userName: func.nome || "Colaborador",
            companyId: func.companyId || companyIdPadrao,
            tipo: "comunicado_admin",
            tipoAlerta: "URGENTE",
            titulo:
              faltas.length === 1
                ? "Falta não justificada pendente"
                : `${faltas.length} faltas não justificadas pendentes`,
            mensagem,
            abrirComoModal: true,
            lida: false,
            criadoPor: perfil?.uid || "",
            criadoPorNome: perfil?.nome || "Administração",
            data: serverTimestamp()
          });
        });

        await batch.commit();
      }

      toast.success(`Alertas enviados para ${faltasPorColaborador.length} colaborador(es)!`);
    } catch (err) {
      console.error("Erro ao alertar todos:", err);
      toast.error("Erro ao enviar alertas em lote.");
    } finally {
      setEnviandoId(null);
    }
  };

  // Imprimir todas as faltas não justificadas listadas
  const handleImprimirFaltas = () => {
    if (faltasPorColaborador.length === 0) {
      toast.error("Não há faltas não justificadas para imprimir.");
      return;
    }

    const periodoLabel =
      mesFiltro === "TODOS"
        ? "Todos os meses"
        : opcoesMeses.find((m) => m.value === mesFiltro)?.label || mesFiltro;

    const emitidoEm = format(new Date(), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR });
    const empresaNome = nomePainel || "PontoFlow";

    const blocosHtml = faltasPorColaborador
      .map(({ func, faltas }) => {
        const linhas = faltas
          .map((dia) => {
            const semSaida = !!dia.ponto_indices?.entrada && !dia.ponto_indices?.saida;
            const diaSemana = format(dia.data, "EEEE", { locale: ptBR });
            const entrada = dia.ponto_indices?.entrada?.time
              ? format(dia.ponto_indices.entrada.time, "HH:mm")
              : "—";
            const saida = dia.ponto_indices?.saida?.time
              ? format(dia.ponto_indices.saida.time, "HH:mm")
              : "—";
            const situacao = semSaida ? "Sem Saída (Falta)" : "Falta não justificada";

            return `
              <tr>
                <td><strong>${format(dia.data, "dd/MM/yyyy")}</strong></td>
                <td style="text-transform: capitalize;">${diaSemana}</td>
                <td>${entrada}</td>
                <td>${saida}</td>
                <td><span class="badge ${semSaida ? "warn" : "danger"}">${situacao}</span></td>
              </tr>
            `;
          })
          .join("");

        return `
          <section class="colab-card">
            <div class="colab-header">
              <div>
                <h3>${func.nome || "Colaborador"}</h3>
                <span class="sub">${func.funcao ? `${func.funcao} • ` : ""}${func.email || ""}</span>
              </div>
              <span class="count-pill">${faltas.length} falta${faltas.length > 1 ? "s" : ""}</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Dia da Semana</th>
                  <th>Entrada</th>
                  <th>Saída</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                ${linhas}
              </tbody>
            </table>
          </section>
        `;
      })
      .join("");

    const html = `
      <!DOCTYPE html>
      <html lang="pt-BR">
        <head>
          <meta charset="UTF-8" />
          <title>Relatório de Faltas Não Justificadas — ${empresaNome}</title>
          <style>
            @page { margin: 14mm; size: A4; }
            * { box-sizing: border-box; }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
              color: #111827;
              margin: 0;
              padding: 0;
              background: #fff;
              font-size: 12px;
            }
            .header {
              display: flex;
              justify-content: space-between;
              align-items: flex-start;
              border-bottom: 2px solid #111827;
              padding-bottom: 12px;
              margin-bottom: 18px;
            }
            .header h1 { margin: 0 0 4px; font-size: 18px; font-weight: 800; }
            .header .empresa { font-size: 13px; font-weight: 700; color: #2563eb; margin-bottom: 2px; }
            .header .meta { text-align: right; font-size: 11px; color: #4b5563; line-height: 1.5; }
            .resumo {
              display: flex;
              gap: 12px;
              margin-bottom: 18px;
            }
            .stat {
              flex: 1;
              border: 1px solid #e5e7eb;
              border-radius: 8px;
              padding: 10px 14px;
              background: #f9fafb;
            }
            .stat span { display: block; font-size: 10px; text-transform: uppercase; color: #6b7280; font-weight: 700; }
            .stat strong { font-size: 20px; font-weight: 800; color: #111827; }
            .colab-card {
              border: 1px solid #d1d5db;
              border-radius: 8px;
              margin-bottom: 14px;
              overflow: hidden;
              page-break-inside: avoid;
            }
            .colab-header {
              display: flex;
              justify-content: space-between;
              align-items: center;
              padding: 10px 14px;
              background: #f3f4f6;
              border-bottom: 1px solid #d1d5db;
            }
            .colab-header h3 { margin: 0; font-size: 14px; font-weight: 800; }
            .colab-header .sub { font-size: 11px; color: #4b5563; }
            .count-pill {
              background: #fee2e2;
              color: #b91c1c;
              font-weight: 800;
              font-size: 11px;
              padding: 4px 10px;
              border-radius: 999px;
            }
            table { width: 100%; border-collapse: collapse; }
            th, td { padding: 7px 12px; text-align: left; border-bottom: 1px solid #e5e7eb; }
            th { font-size: 10px; text-transform: uppercase; color: #4b5563; background: #fafafa; }
            tbody tr:last-child td { border-bottom: none; }
            .badge {
              display: inline-block;
              padding: 2px 8px;
              border-radius: 999px;
              font-size: 10.5px;
              font-weight: 700;
            }
            .badge.danger { background: #fee2e2; color: #b91c1c; }
            .badge.warn { background: #fef3c7; color: #b45309; }
            @media print {
              body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <div class="empresa">${empresaNome}</div>
              <h1>Relatório de Faltas Não Justificadas</h1>
            </div>
            <div class="meta">
              <div><strong>Período:</strong> ${periodoLabel}</div>
              <div><strong>Emitido em:</strong> ${emitidoEm}</div>
            </div>
          </div>

          <div class="resumo">
            <div class="stat">
              <span>Total de Faltas Não Justificadas</span>
              <strong>${totalFaltas}</strong>
            </div>
            <div class="stat">
              <span>Colaboradores com Pendências</span>
              <strong>${faltasPorColaborador.length}</strong>
            </div>
          </div>

          ${blocosHtml}

          <script>
            window.onload = function () {
              window.focus();
              window.print();
            };
          </script>
        </body>
      </html>
    `;

    const win = window.open("", "_blank");
    if (!win) {
      toast.error("Permita pop-ups no navegador para imprimir o relatório.");
      return;
    }
    win.document.write(html);
    win.document.close();
  };

  return (
    <Container>
      <Cabecalho>
        <div>
          <h2>Faltas não justificadas</h2>
          <p>Filtre por colaborador para visualizar pendências e enviar alertas diretos no aplicativo.</p>
        </div>
        {faltasPorColaborador.length > 0 && (
          <GrupoAcoesCabecalho>
            <BtnImprimir
              type="button"
              onClick={handleImprimirFaltas}
              title="Imprimir relatório de todas as faltas listadas"
            >
              <FiPrinter size={15} />
              <span>Imprimir Faltas</span>
            </BtnImprimir>

            <BtnAlertarTodos
              type="button"
              disabled={enviandoId !== null}
              onClick={handleAlertarTodosFiltrados}
            >
              <FiSend size={15} />
              {enviandoId === "TODOS"
                ? "Enviando alertas..."
                : `Alertar Todos (${faltasPorColaborador.length})`}
            </BtnAlertarTodos>
          </GrupoAcoesCabecalho>
        )}
      </Cabecalho>

      <CardsResumo>
        <CardStat>
          <StatIcon $cor="#e74c3c">
            <FiAlertCircle size={20} />
          </StatIcon>
          <div>
            <span>Total de Faltas Não Justificadas</span>
            <strong>{totalFaltas}</strong>
          </div>
        </CardStat>

        <CardStat>
          <StatIcon $cor="#f39c12">
            <FiUsers size={20} />
          </StatIcon>
          <div>
            <span>Colaboradores com Pendências</span>
            <strong>{faltasPorColaborador.length}</strong>
          </div>
        </CardStat>
      </CardsResumo>

      <BarraFiltros>
        <CampoBusca>
          <FiSearch size={16} />
          <input
            type="text"
            placeholder="Filtrar pelo nome do colaborador..."
            value={buscaTexto}
            onChange={(e) => setBuscaTexto(e.target.value)}
          />
        </CampoBusca>

        <SeletorBox>
          <SeletorAcordeao
            opcoes={opcoesColaboradores}
            value={colaboradorSelecionado}
            onChange={(val) => setColaboradorSelecionado(val)}
          />
        </SeletorBox>

        <SeletorBox $small>
          <SeletorAcordeao
            opcoes={opcoesMeses}
            value={mesFiltro}
            onChange={(val) => setMesFiltro(val)}
          />
        </SeletorBox>
      </BarraFiltros>

      {faltasPorColaborador.length === 0 ? (
        <EstadoVazio>
          <FiCheckCircle size={36} color="#2ecc71" />
          <h3>Nenhuma falta não justificada encontrada</h3>
          <p>
            {colaboradorSelecionado || buscaTexto || mesFiltro !== "TODOS"
              ? "Nenhum registro pendente para os filtros selecionados."
              : "Todos os colaboradores estão em dia com seus registros e justificativas."}
          </p>
        </EstadoVazio>
      ) : (
        <ListaGrupos>
          {faltasPorColaborador.map(({ func, faltas }) => {
            const enviandoEste = enviandoId === `func-${func.id}`;
            return (
              <CardColaborador key={func.id}>
                <CardColabHeader>
                  <ColabIdentidade>
                    <AvatarIcon>
                      <FiUser size={18} />
                    </AvatarIcon>
                    <div>
                      <h4>{func.nome || "Colaborador"}</h4>
                      <span>
                        {func.funcao ? `${func.funcao} • ` : ""}
                        {faltas.length} falta{faltas.length > 1 ? "s" : ""} não justificada{faltas.length > 1 ? "s" : ""}
                      </span>
                    </div>
                  </ColabIdentidade>

                  <BtnAlertarColab
                    type="button"
                    disabled={enviandoId !== null}
                    onClick={() => handleAlertarColaborador(func, faltas)}
                  >
                    <FiBell size={15} />
                    {enviandoEste ? "Enviando..." : "Alertar Faltas Não Justificadas"}
                  </BtnAlertarColab>
                </CardColabHeader>

                <TabelaWrapper>
                  <TabelaFaltas>
                    <thead>
                      <tr>
                        <th>Data</th>
                        <th>Dia da Semana</th>
                        <th>Entrada</th>
                        <th>Saída</th>
                        <th>Motivo / Status</th>
                        <th style={{ textAlign: "right" }}>Ação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {faltas.map((dia) => {
                        const semSaida = !!dia.ponto_indices?.entrada && !dia.ponto_indices?.saida;
                        const diaSemana = format(dia.data, "EEEE", { locale: ptBR });
                        const enviandoDia = enviandoId === `dia-${func.id}-${dia.dataKey}`;

                        return (
                          <tr key={dia.dataKey}>
                            <td>
                              <DataCell>
                                <FiCalendar size={13} />
                                <strong>{format(dia.data, "dd/MM/yyyy")}</strong>
                              </DataCell>
                            </td>
                            <td style={{ textTransform: "capitalize" }}>{diaSemana}</td>
                            <td>
                              {dia.ponto_indices?.entrada?.time
                                ? format(dia.ponto_indices.entrada.time, "HH:mm")
                                : "—"}
                            </td>
                            <td>
                              {dia.ponto_indices?.saida?.time
                                ? format(dia.ponto_indices.saida.time, "HH:mm")
                                : "—"}
                            </td>
                            <td>
                              <BadgeFalta $incompleto={semSaida}>
                                {semSaida ? <FiClock size={12} /> : <FiAlertCircle size={12} />}
                                {semSaida ? "Sem Saída (Falta)" : "Falta não justificada"}
                              </BadgeFalta>
                            </td>
                            <td style={{ textAlign: "right" }}>
                              <BtnAlertarDia
                                type="button"
                                disabled={enviandoId !== null}
                                onClick={() => handleAlertarDia(func, dia)}
                                title={`Alertar ${func.nome} sobre o dia ${format(dia.data, "dd/MM/yyyy")}`}
                              >
                                <FiBell size={13} />
                                {enviandoDia ? "Enviando..." : "Alertar"}
                              </BtnAlertarDia>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </TabelaFaltas>
                </TabelaWrapper>
              </CardColaborador>
            );
          })}
        </ListaGrupos>
      )}
    </Container>
  );
}

/* ─── STYLED COMPONENTS ───────────────────────────────────────── */

const Container = styled.div`
  display: flex;
  flex-direction: column;
  gap: 20px;
`;

const Cabecalho = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 14px;

  h2 {
    margin: 0;
    font-size: 22px;
    font-weight: 800;
    color: ${({ theme }) => theme.cores.texto};
  }

  p {
    margin: 4px 0 0;
    font-size: 13px;
    color: ${({ theme }) => theme.cores.texto2};
  }
`;

const GrupoAcoesCabecalho = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
`;

const BtnImprimir = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 42px;
  padding: 0 16px;
  border-radius: 10px;
  border: 1px solid ${({ theme }) => theme.cores.borda};
  background: ${({ theme }) => theme.cores.card};
  color: ${({ theme }) => theme.cores.texto};
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    border-color: ${({ theme }) => theme.cores.azul};
    color: ${({ theme }) => theme.cores.azul};
    background: ${({ theme }) => theme.cores.azul}12;
  }
`;

const BtnAlertarTodos = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 42px;
  padding: 0 18px;
  border-radius: 10px;
  border: 0;
  background: linear-gradient(135deg, #e74c3c, #c0392b);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.2s;
  box-shadow: 0 4px 14px rgba(231, 76, 60, 0.25);

  &:hover:not(:disabled) {
    filter: brightness(1.08);
    transform: translateY(-1px);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const CardsResumo = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 14px;
`;

const CardStat = styled.div`
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 18px;
  border-radius: 14px;
  background: ${({ theme }) => theme.cores.card};
  border: 1px solid ${({ theme }) => theme.cores.borda};

  div {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  span {
    font-size: 12px;
    font-weight: 600;
    color: ${({ theme }) => theme.cores.texto2};
  }

  strong {
    font-size: 24px;
    font-weight: 800;
    color: ${({ theme }) => theme.cores.texto};
  }
`;

const StatIcon = styled.div`
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: ${({ $cor }) => `${$cor}18`};
  color: ${({ $cor }) => $cor};
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
`;

const BarraFiltros = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px;
  border-radius: 16px;
  background: ${({ theme }) => theme.cores.card};
  border: 1px solid ${({ theme }) => theme.cores.borda};
`;

const CampoBusca = styled.div`
  flex: 1;
  min-width: 240px;
  position: relative;
  display: flex;
  align-items: center;

  svg {
    position: absolute;
    left: 14px;
    color: ${({ theme }) => theme.cores.texto2};
    pointer-events: none;
  }

  input {
    width: 100%;
    height: 44px;
    padding: 0 14px 0 42px;
    border-radius: ${({ theme }) => theme.raio.lg};
    background: ${({ theme }) => theme.cores.superficie};
    border: 1px solid ${({ theme }) => theme.cores.borda};
    color: ${({ theme }) => theme.cores.texto};
    font-size: 13.5px;
    outline: none;
    transition: border-color 0.2s, box-shadow 0.2s;

    &:hover {
      border-color: ${({ theme }) => theme.cores.bordaForte};
    }

    &:focus {
      border-color: ${({ theme }) => theme.cores.azul};
      box-shadow: 0 0 0 3px ${({ theme }) => theme.cores.azul}22;
    }

    &::placeholder {
      color: ${({ theme }) => theme.cores.texto2};
      opacity: 0.7;
    }
  }
`;

const SeletorBox = styled.div`
  width: ${({ $small }) => ($small ? "195px" : "250px")};
  flex-shrink: 0;

  @media (max-width: 720px) {
    width: 100%;
  }
`;

const EstadoVazio = styled.div`
  padding: 48px 24px;
  border-radius: 16px;
  background: ${({ theme }) => theme.cores.card};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;

  h3 {
    margin: 6px 0 0;
    font-size: 16px;
    font-weight: 700;
    color: ${({ theme }) => theme.cores.texto};
  }

  p {
    margin: 0;
    font-size: 13px;
    color: ${({ theme }) => theme.cores.texto2};
  }
`;

const ListaGrupos = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

const CardColaborador = styled.div`
  background: ${({ theme }) => theme.cores.card};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 16px;
  overflow: hidden;
`;

const CardColabHeader = styled.div`
  padding: 16px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  background: ${({ theme }) => theme.cores.superficie2};
  border-bottom: 1px solid ${({ theme }) => theme.cores.borda};
`;

const ColabIdentidade = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;

  h4 {
    margin: 0;
    font-size: 15px;
    font-weight: 800;
    color: ${({ theme }) => theme.cores.texto};
  }

  span {
    font-size: 12px;
    color: ${({ theme }) => theme.cores.texto2};
  }
`;

const AvatarIcon = styled.div`
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: rgba(231, 76, 60, 0.14);
  color: #e74c3c;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
`;

const BtnAlertarColab = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 38px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid rgba(231, 76, 60, 0.35);
  background: rgba(231, 76, 60, 0.12);
  color: #e74c3c;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.2s;

  &:hover:not(:disabled) {
    background: #e74c3c;
    color: #fff;
    border-color: #e74c3c;
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
`;

const TabelaWrapper = styled.div`
  width: 100%;
  overflow-x: auto;
`;

const TabelaFaltas = styled.table`
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;

  th, td {
    padding: 12px 18px;
    text-align: left;
    white-space: nowrap;
  }

  th {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    color: ${({ theme }) => theme.cores.texto2};
    background: ${({ theme }) => theme.cores.tabelaHeader};
    border-bottom: 1px solid ${({ theme }) => theme.cores.tabelaBorda};
  }

  td {
    color: ${({ theme }) => theme.cores.texto};
    border-bottom: 1px solid ${({ theme }) => theme.cores.tabelaBorda};
  }

  tbody tr:last-child td {
    border-bottom: none;
  }

  tbody tr:hover {
    background: ${({ theme }) => theme.cores.tabelaLinhaHover};
  }
`;

const DataCell = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: ${({ theme }) => theme.cores.texto};

  svg {
    color: ${({ theme }) => theme.cores.texto2};
  }
`;

const BadgeFalta = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 700;
  background: ${({ $incompleto }) =>
    $incompleto ? "rgba(243, 156, 18, 0.14)" : "rgba(231, 76, 60, 0.14)"};
  color: ${({ $incompleto }) => ($incompleto ? "#f39c12" : "#e74c3c")};
`;

const BtnAlertarDia = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 11px;
  border-radius: 8px;
  border: 1px solid rgba(47, 129, 247, 0.35);
  background: rgba(47, 129, 247, 0.1);
  color: #2f81f7;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s;

  &:hover:not(:disabled) {
    background: #2f81f7;
    color: #fff;
    border-color: #2f81f7;
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
`;
