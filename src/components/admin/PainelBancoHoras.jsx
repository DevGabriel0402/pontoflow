// src/components/admin/PainelBancoHoras.jsx
import React, { useState, useEffect, useMemo } from "react";
import styled from "styled-components";
import { toast } from "react-hot-toast";
import {
  collection, query, where, orderBy, getDocs, addDoc, deleteDoc, doc, serverTimestamp, onSnapshot, updateDoc
} from "firebase/firestore";
import { db } from "../../services/firebase";
import { corrigirCompanyFn } from "../../services/funcoes";
import { useAuth } from "../../contexts/AuthContexto";
import { useConfig } from "../../contexts/ConfigContexto";
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameDay, isWeekend, startOfToday, subDays, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  FiChevronRight, FiChevronDown, FiCalendar, FiPlus, FiMinus, FiPrinter,
  FiDownload, FiSearch, FiCheckCircle, FiAlertTriangle, FiAlertCircle,
  FiTrendingUp, FiTrendingDown, FiClock, FiTrash2, FiX, FiEdit2,
  FiRefreshCw, FiFile, FiMapPin
} from "react-icons/fi";
import { exportarParaCsv } from "../../utils/exportarCsv";
import {
  horaParaMin,
  formatarSaldo,
  formatarDuracao,
  calcularResumoDiario
} from "../../utils/pontoUtils";
import { useAdminFuncionarios } from "../../hooks/useAdminFuncionarios";

import SeletorAcordeao from "../SeletorAcordeao";
import ModalConfirmacao from "../ModalConfirmacao";
import ModalEditarPonto from "./ModalEditarPonto";
import ModalAjusteIntervalo from "./ModalAjusteIntervalo";
import ModalMapaDiaPonto from "./ModalMapaDiaPonto";
import { MOTIVOS_JUSTIFICATIVA } from "../colaborador/ModalJustificativa";

// Wrapper seguro contra "Invalid Date"
function safeFormat(dateObj, fmtStr) {
  if (!dateObj) return "—";
  try {
    return format(dateObj, fmtStr, { locale: ptBR });
  } catch (e) {
    console.error("SafeFormat Error:", e, dateObj);
    return "Data Inv.";
  }
}

// (Funções helpers movidas para src/utils/pontoUtils.js)
const getMotivoLabel = (motivoValue) => {
  const m = MOTIVOS_JUSTIFICATIVA.find(opt => opt.value === motivoValue);
  return m ? m.label : "Justificado";
};

// ─── Componente principal ─────────────────────────────────────────────────────

export default function PainelBancoHoras({ funcionarios, pontos }) {
  const { perfil, usuario, isSuperAdmin } = useAuth();
  const podeAjustar = isSuperAdmin || perfil?.podeAjustarBancoHoras !== false;
  const podeEditarDia = isSuperAdmin || !!perfil?.podeEditarDia;
  const podeZerar = isSuperAdmin || !!perfil?.podeZerarBancoHoras;
  const podeExcluir = isSuperAdmin || !!perfil?.podeExcluirPontos;
  const podeIntervalo = isSuperAdmin || !!perfil?.podeAjustarIntervalo || !!perfil?.podeEditarDia;

  const { config } = useConfig();
  const feriados = config?.feriados || [];
  const temPonto = (id) => {
    const ativos = config?.regras?.pontosAtivos || ['entrada', 'saida'];
    return ativos.includes(id);
  };

  // Período: mês/ano
  const hoje = new Date();
  const [mesSelecionado, setMesSelecionado] = useState(hoje.getMonth()); // 0–11
  const [anoSelecionado, setAnoSelecionado] = useState(hoje.getFullYear());

  // Lançamentos manuais do Firestore
  const [lancamentos, setLancamentos] = useState([]);

  // Linha expandida
  const [expandido, setExpandido] = useState(null);
  // Acordeon de ajustes manuais por colaborador (recolhido por padrão)
  const [ajustesExpandidos, setAjustesExpandidos] = useState({});

  // Modal ajuste manual
  const [modalAberto, setModalAberto] = useState(false);
  const [modalEditPontoAberto, setModalEditPontoAberto] = useState(false);
  const [dadosEditPonto, setDadosEditPonto] = useState(null);
  const [funcSelecionado, setFuncSelecionado] = useState(null);
  const [tipo, setTipo] = useState("CREDITO");
  const [horas, setHoras] = useState("");
  const [minutos, setMinutos] = useState("");
  const [descricao, setDescricao] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);

  // Modal Confirmação (Excluir ajuste)
  const [confirmarExclusao, setConfirmarExclusao] = useState({ aberto: false, id: null });

  // Modal Confirmação (Excluir dia inteiro - Master)
  const [confirmarExclusaoDia, setConfirmarExclusaoDia] = useState({ aberto: false, userId: null, dataKey: null, userName: null });

  // Modal Ajuste em Lote por Intervalo (Master)
  const [modalIntervaloAberto, setModalIntervaloAberto] = useState(false);

  // Modal Confirmação (Zerar Horas de Todos / Individual)
  const [confirmarZerar, setConfirmarZerar] = useState(false);
  const [confirmarZerarFunc, setConfirmarZerarFunc] = useState({ aberto: false, funcId: null, funcNome: null });
  const [zerandoHoras, setZerandoHoras] = useState(false);

  // Modal Mapa das Batidas do Dia
  const [modalMapaDia, setModalMapaDia] = useState({ aberto: false, dia: null, func: null });

  // Busca lançamentos manuais do Firestore
  useEffect(() => {
    if (!perfil?.companyId) return;
    const q = query(
      collection(db, "banco_horas"),
      where("companyId", "==", perfil.companyId),
      orderBy("criadoEm", "desc")
    );
    const unsub = onSnapshot(q, (snap) => {
      setLancamentos(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  }, [perfil?.companyId]);

  // Data limite (fim do mês selecionado)
  const fimDoPeriodo = useMemo(() => {
    return endOfMonth(new Date(anoSelecionado, mesSelecionado, 1));
  }, [anoSelecionado, mesSelecionado]);

  // Filtrar pontos ATÉ o fim do período selecionado (acumulativo)
  const pontosAtePeriodo = useMemo(() => {
    return (pontos || []).filter((p) => {
      // Prioriza a data original do trabalho (retroativo) sobre a data de criação
      let d;
      if (p.dataHoraOriginal) {
        d = new Date(p.dataHoraOriginal);
      } else {
        d = p.criadoEm?.toDate ? p.criadoEm.toDate() : (p.criadoEm ? new Date(p.criadoEm) : null);
      }
      if (!d) return false;
      return d <= fimDoPeriodo;
    });
  }, [pontos, fimDoPeriodo]);

  // Lançamentos manuais ATÉ o fim do período selecionado (acumulativo)
  const lancamentosAtePeriodo = useMemo(() => {
    return lancamentos.filter((l) => {
      // Prioriza dataReferencia (ISO string YYYY-MM-DD) para abonos e ajustes retroativos
      let d;
      if (l.dataReferencia) {
        // Usa meio-dia para evitar problemas de timezone na comparação <= fimDoPeriodo
        d = new Date(`${l.dataReferencia}T12:00:00`);
      } else {
        if (!l.criadoEm) {
          return (new Date(anoSelecionado, mesSelecionado, 1)) >= startOfMonth(hoje);
        }
        d = l.criadoEm?.toDate ? l.criadoEm.toDate() : null;
      }

      if (!d) return false;
      return d <= fimDoPeriodo;
    });
  }, [lancamentos, fimDoPeriodo, hoje, anoSelecionado, mesSelecionado]);

  // Colaboradores (sem admins) ordenados A-Z
  const colaboradores = useMemo(
    () =>
      (funcionarios || [])
        .filter((f) => f.role !== "admin")
        .slice()
        .sort((a, b) => (a.nome || "").localeCompare(b.nome || "", "pt-BR", { sensitivity: "base" })),
    [funcionarios]
  );

  // Para cada colaborador, calcula o resumo
  const resumoPorFunc = useMemo(() => {
    const inicioMes = startOfMonth(new Date(anoSelecionado, mesSelecionado, 1));

    return colaboradores.map((f) => {
      try {
        const pontosFunc = pontosAtePeriodo.filter((p) => p.userId === f.id);

        const dZerado = f.bancoHorasZeradoEm?.toDate
          ? f.bancoHorasZeradoEm.toDate()
          : (f.bancoHorasZeradoEm ? new Date(f.bancoHorasZeradoEm) : null);

        // Filtrar apenas lançamentos feitos após a data de zeramento
        const lancamentosValidos = lancamentosAtePeriodo.filter((l) => {
          if (l.userId !== f.id) return false;
          if (!dZerado) return true;
          let dLanc = l.criadoEm?.toDate ? l.criadoEm.toDate() : (l.dataReferencia ? new Date(`${l.dataReferencia}T12:00:00`) : null);
          if (dLanc && dLanc < dZerado) return false;
          return true;
        });

        // Extrair todos os abonos válidos até o fim do período
        const abonosFunc = {};
        lancamentosValidos
          .filter(l => (
            (l.origem === "JUSTIFICATIVA_APROVADA" && (
              (l.minutos === 0 && l.descricao?.includes("Abono de Falta")) ||
              l.motivo === "FOLGA_COMPENSATORIA"
            )) ||
            (l.origem === "ABONO_MANUAL")
          ))
          .forEach(l => {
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

        // Injetar Ausências/Férias/Recessos e Acordos de Horário configurados na empresa
        const acordosFunc = {};
        (config?.ausencias || []).forEach(aus => {
          if (aus.userId === f.id || !aus.userId) {
            try {
              let d = new Date(`${aus.dataInicio}T12:00:00`);
              const f_end = new Date(`${aus.dataFim}T12:00:00`);
              while (d <= f_end) {
                const key = format(d, "yyyy-MM-dd");
                if (aus.tipo === "ACORDO") {
                  acordosFunc[key] = {
                    horaEntrada: aus.horaEntrada,
                    horaSaida: aus.horaSaida,
                    motivo: aus.motivo || "",
                    diaUnico: aus.dataInicio === aus.dataFim
                  };
                } else {
                  abonosFunc[key] = aus.motivo || (aus.tipo === "FERIAS" ? "Férias" : (aus.tipo === "RECESSO" ? "Recesso" : (aus.tipo === "FERIADO" ? "Feriado" : "Abonado")));
                }
                d.setDate(d.getDate() + 1);
              }
            } catch (e) { console.error("Erro ao processar ausência no BH:", e); }
          }
        });

        // Calcula o resumo histórico até o fim do período (considerando zeramento anterior se houver)
        const dataCriacao = dZerado || (f.criadoEm?.toDate ? f.criadoEm.toDate() : (f.criadoEm ? new Date(f.criadoEm) : new Date(2025, 0, 1)));
        const periodoInicioGeral = format(dataCriacao, "yyyy-MM-dd");
        const periodoFimGeral = format(fimDoPeriodo, "yyyy-MM-dd");

        const todosDias = calcularResumoDiario(
          pontosFunc,
          f.jornadas || f.jornada,
          abonosFunc,
          f.cargaHorariaSemanal,
          periodoInicioGeral,
          periodoFimGeral,
          feriados,
          dataCriacao,
          acordosFunc,
          config?.regras?.novaJornada40h,
          f.historicoJornadas
        );

        // Período exato do mês/ano selecionado para o detalhamento diário
        const periodoInicioMes = format(inicioMes, "yyyy-MM-dd");
        const fimLimite = fimDoPeriodo < hoje ? fimDoPeriodo : hoje;
        const periodoFimMes = format(fimLimite, "yyyy-MM-dd");

        const dias = calcularResumoDiario(
          pontosFunc,
          f.jornadas || f.jornada,
          abonosFunc,
          f.cargaHorariaSemanal,
          periodoInicioMes,
          periodoFimMes,
          feriados,
          dataCriacao,
          acordosFunc,
          config?.regras?.novaJornada40h,
          f.historicoJornadas
        ).sort((a, b) => b.data - a.data);

        // Totais Acumulados (Saldo Histórico)
        const somaAutoMinutos = todosDias.reduce((acc, d) => acc + (d.diferenca ?? 0), 0);
        const somaManualMinutos = lancamentosValidos
          .reduce((acc, l) => acc + (l.tipo === "CREDITO" ? l.minutos : -l.minutos), 0);
        const saldoTotal = somaAutoMinutos + somaManualMinutos;

        // Totais do Mês Selecionado (apenas para exibição se necessário, mas o principal é o acumulado)
        const totalTrabalhadoMinutos = dias.reduce((acc, d) => acc + (d.minutosTrabalhados ?? 0), 0);
        const totalEsperadoMinutos = dias.reduce((acc, d) => acc + (d.minutosEsperados ?? 0), 0);

        const diasUteis = dias.filter(d => d.minutosEsperados > 0).length;
        const mediaTrabalhadaDia = diasUteis > 0 ? Math.floor(totalTrabalhadoMinutos / diasUteis) : 0;

        // Calcular minutos de um dia (base Segunda) para converter horas -> dias
        const jornadaMin = (() => {
          if (f.jornadas?.segunda?.ativo) {
            const ls = f.jornadas.segunda;
            const i = horaParaMin(ls.entrada) || 0;
            const fim = horaParaMin(ls.saida) || 0;
            let pausa = ls.intervaloMin ?? 60;
            if (ls.inicioIntervalo && ls.fimIntervalo) {
              pausa = Math.max(0, (horaParaMin(ls.fimIntervalo) || 0) - (horaParaMin(ls.inicioIntervalo) || 0));
            }
            return Math.max(1, fim - i - pausa);
          }
          if (f.jornada?.entrada && f.jornada?.saida) {
            const ini = horaParaMin(f.jornada.entrada);
            const fim = horaParaMin(f.jornada.saida);
            const pausa = f.jornada.intervaloMin ?? 60;
            return Math.max(1, fim - ini - pausa);
          }
          return 480; // fallback 8h
        })();

        const saldoTotalDias = saldoTotal / jornadaMin;

        return {
          func: f,
          dias,
          lancamentosValidos,
          totalTrabalhadoMinutos,
          totalEsperadoMinutos,
          somaAutoMinutos,
          somaManualMinutos,
          saldoTotal,
          mediaTrabalhadaDia,
          saldoTotalDias
        };
      } catch (err) {
        console.error("ERRO GRAVE ao processar resumo de", f.nome, err);
        return null; // Return null so we don't crash the whole app
      }
    }).filter(Boolean);
  }, [colaboradores, pontosAtePeriodo, lancamentosAtePeriodo, mesSelecionado, anoSelecionado, fimDoPeriodo]);

  // Meses para o seletor
  const meses = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
  ];

  // Anos disponíveis (últimos 3 anos)
  const anos = [hoje.getFullYear() - 2, hoje.getFullYear() - 1, hoje.getFullYear()];

  const handleExportarCSV = () => {
    const dadosParaExportar = resumoPorFunc.map(({ func, totalTrabalhadoMinutos, totalEsperadoMinutos, somaAutoMinutos, somaManualMinutos, saldoTotal, mediaTrabalhadaDia, saldoTotalDias }) => ({
      nome: func.nome || "—",
      jornada: func.jornadas ? "Semanal" : (func.jornada ? `${func.jornada.entrada} - ${func.jornada.saida}` : "—"),
      totalTrabalhado: formatarDuracao(totalTrabalhadoMinutos),
      totalEsperado: formatarDuracao(totalEsperadoMinutos),
      mediaDiaria: formatarDuracao(mediaTrabalhadaDia),
      saldoAuto: formatarSaldo(somaAutoMinutos),
      ajustes: formatarSaldo(somaManualMinutos),
      saldoTotalHoras: formatarSaldo(saldoTotal),
      saldoTotalDias: `${saldoTotalDias >= 0 ? "+" : ""}${saldoTotalDias.toFixed(2)} dias`,
    }));

    exportarParaCsv({
      dados: dadosParaExportar,
      colunas: ["Funcionário", "Jornada", "Total Trabalhado", "Total Esperado", "Média Diária", "Saldo Auto", "Ajustes", "Saldo Total (Horas)", "Saldo Total (Dias)"],
      chaves: ["nome", "jornada", "totalTrabalhado", "totalEsperado", "mediaDiaria", "saldoAuto", "ajustes", "saldoTotalHoras", "saldoTotalDias"],
      nomeArquivo: `banco_horas_${meses[mesSelecionado]}_${anoSelecionado}.csv`
    });
    toast.success("Banco de Horas exportado!");
  };

  const handleLancar = async (e) => {
    e.preventDefault();
    const totalMin = (parseInt(horas || 0) * 60) + parseInt(minutos || 0);
    if (totalMin <= 0) return toast.error("Informe a quantidade de horas/minutos.");
    if (!funcSelecionado) return toast.error("Selecione um funcionário.");
    if (!descricao.trim()) return toast.error("Adicione uma descrição.");

    const companyId = perfil?.companyId;
    if (!companyId) {
      return toast.error("Erro: ID da empresa não identificado. Tente recarregar a página.");
    }

    setCarregando(true);
    try {
      await addDoc(collection(db, "banco_horas"), {
        userId: funcSelecionado,
        companyId,
        tipo,
        minutos: totalMin,
        descricao: descricao.trim(),
        origem: "MANUAL",
        criadoEm: serverTimestamp(),
        criadoPor: perfil?.uid || "admin",
      });
      toast.success(`${tipo === "CREDITO" ? "Crédito" : "Débito"} lançado!`);
      setModalAberto(false);
      // Limpar campos
      setHoras(""); setMinutos(""); setDescricao(""); setFuncSelecionado(null);
    } catch (err) {
      console.error("Erro ao lançar horas:", err);
      toast.error("Erro ao salvar no banco de dados.");
    } finally {
      setCarregando(false);
    }
  };

  const abrirModal = (funcId) => {
    setFuncSelecionado(funcId);
    setModalAberto(true);
  };

  const handleSincronizar = async () => {
    setSincronizando(true);
    try {
      toast.loading("Sincronizando vínculos...", { id: "sync-bh" });
      const res = await corrigirCompanyFn();

      if (res?.usersCorrigidos > 0 || res?.pontosCorrigidos > 0) {
        toast.success(`Sincronizado! Foram corrigidos vínculos de ${res.usersCorrigidos} usuários e ${res.pontosCorrigidos} pontos/horas.`, { id: "sync-bh" });
      } else {
        toast.success("Tudo certo! Banco de horas e vínculos estão em dia.", { id: "sync-bh" });
      }
    } catch (err) {
      console.error(err);
      toast.error(err?.message || "Erro ao sincronizar vínculos e saldos.", { id: "sync-bh" });
    } finally {
      setSincronizando(false);
    }
  };

  const handleZerarTodasHoras = async () => {
    const companyId = perfil?.companyId;
    if (!companyId) return;
    setZerandoHoras(true);
    try {
      // 1. Deletar todos os lançamentos manuais em banco_horas da empresa no Firestore
      const bhRef = collection(db, "banco_horas");
      const bhSnap = await getDocs(query(bhRef, where("companyId", "==", companyId)));
      const deletePromises = bhSnap.docs.map((d) => deleteDoc(doc(db, "banco_horas", d.id)));
      await Promise.all(deletePromises);

      // 2. Atualizar todos os colaboradores no Firestore registrando a data de zeramento
      const userPromises = colaboradores.map((f) =>
        updateDoc(doc(db, "users", f.id), {
          bancoHorasZeradoEm: serverTimestamp(),
        })
      );
      await Promise.all(userPromises);

      toast.success("Saldo de horas zerado no Firestore para todos os colaboradores!");
    } catch (err) {
      console.error("Erro ao zerar horas no Firestore:", err);
      toast.error("Erro ao zerar saldos no Firestore.");
    } finally {
      setZerandoHoras(false);
      setConfirmarZerar(false);
    }
  };

  const handleZerarHorasFunc = async () => {
    const { funcId, funcNome } = confirmarZerarFunc;
    if (!funcId) return;
    setZerandoHoras(true);
    try {
      // 1. Deletar os lançamentos manuais do banco_horas deste usuário no Firestore
      const bhRef = collection(db, "banco_horas");
      const bhSnap = await getDocs(query(bhRef, where("userId", "==", funcId)));
      const deletePromises = bhSnap.docs.map((d) => deleteDoc(doc(db, "banco_horas", d.id)));
      await Promise.all(deletePromises);

      // 2. Marcar data de zeramento no documento do usuário no Firestore
      await updateDoc(doc(db, "users", funcId), {
        bancoHorasZeradoEm: serverTimestamp(),
      });

      toast.success(`Saldo de horas de ${funcNome} zerado no Firestore!`);
    } catch (err) {
      console.error("Erro ao zerar horas do colaborador:", err);
      toast.error("Erro ao zerar saldo no Firestore.");
    } finally {
      setZerandoHoras(false);
      setConfirmarZerarFunc({ aberto: false, funcId: null, funcNome: null });
    }
  };

  const handleExcluirLancamento = async () => {
    const id = confirmarExclusao.id;
    if (!id) return;

    try {
      await deleteDoc(doc(db, "banco_horas", id));
      toast.success("Ajuste excluído com sucesso!");
    } catch (err) {
      console.error("Erro ao excluir ajuste:", err);
      toast.error("Erro ao excluir o ajuste.");
    } finally {
      setConfirmarExclusao({ aberto: false, id: null });
    }
  };

  const handleExcluirDia = async () => {
    const { userId, dataKey } = confirmarExclusaoDia;
    if (!userId || !dataKey) return;

    try {
      toast.loading("Excluindo registros do dia...", { id: "del-dia" });
      const pontosRef = collection(db, "pontos");
      const snap = await getDocs(query(
        pontosRef,
        where("userId", "==", userId)
      ));

      const deletes = [];
      snap.docs.forEach((d) => {
        const p = d.data();
        let dataP;
        if (p.dataHoraOriginal) {
          dataP = format(new Date(p.dataHoraOriginal), "yyyy-MM-dd");
        } else if (p.criadoEm?.toDate) {
          dataP = format(p.criadoEm.toDate(), "yyyy-MM-dd");
        } else if (p.criadoEm) {
          dataP = format(new Date(p.criadoEm), "yyyy-MM-dd");
        }
        if (dataP === dataKey) {
          deletes.push(deleteDoc(doc(db, "pontos", d.id)));
        }
      });

      await Promise.all(deletes);
      toast.success(`${deletes.length} registro(s) excluído(s) com sucesso!`, { id: "del-dia" });
    } catch (err) {
      console.error("Erro ao excluir dia:", err);
      toast.error("Erro ao excluir registros do dia.", { id: "del-dia" });
    } finally {
      setConfirmarExclusaoDia({ aberto: false, userId: null, dataKey: null, userName: null });
    }
  };

  const handleAbonarDia = async () => {
    const { userId, dataKey, userName } = confirmarExclusaoDia;
    if (!userId || !dataKey) return;

    try {
      await addDoc(collection(db, "banco_horas"), {
        userId,
        companyId: perfil?.companyId,
        tipo: "CREDITO",
        minutos: 0,
        descricao: `Abono de Falta - ${dataKey.split('-').reverse().join('/')}`,
        origem: "ABONO_MANUAL",
        dataReferencia: dataKey,
        criadoEm: serverTimestamp()
      });
      toast.success(`Dia ${dataKey} abonado para ${userName}!`);
    } catch (err) {
      console.error("Erro ao abonar dia:", err);
      toast.error("Erro ao abonar o dia.");
    } finally {
      setConfirmarExclusaoDia({ aberto: false, userId: null, dataKey: null, userName: null });
    }
  };

  return (
    <>
      {/* ── Cabeçalho ── */}
      <Topo>
        <TituloBloco>
          <FiClock size={22} />
          <h2>Banco de Horas</h2>
          <Subtitulo>Cálculo automático por histórico de ponto</Subtitulo>
        </TituloBloco>

        <FiltrosPeriodo>
          <SeletorWrapper>
            <SeletorAcordeao
              opcoes={meses.map((m, i) => ({ value: i, label: m }))}
              value={mesSelecionado}
              onChange={(val) => setMesSelecionado(Number(val))}
            />
          </SeletorWrapper>
          <SeletorWrapper $small>
            <SeletorAcordeao
              opcoes={[hoje.getFullYear() - 2, hoje.getFullYear() - 1, hoje.getFullYear()].map(a => ({ value: a, label: String(a) }))}
              value={anoSelecionado}
              onChange={(val) => setAnoSelecionado(Number(val))}
            />
          </SeletorWrapper>
          <BotaoAjuste
            onClick={() => {
              if (!podeAjustar) return toast.error("Você não possui permissão para lançar ajustes manuais no Banco de Horas.");
              setModalAberto(true);
            }}
            style={!podeAjustar ? { opacity: 0.5 } : {}}
            title={!podeAjustar ? "Sem permissão para ajuste manual" : "Lançar ajuste manual"}
          >
            <FiPlus size={15} />
            Ajuste Manual
          </BotaoAjuste>

          {podeIntervalo && (
            <BotaoAjuste onClick={() => setModalIntervaloAberto(true)} $purple title="Ajuste em lote por intervalo">
              <FiCalendar size={15} />
              Ajustar por Intervalo
            </BotaoAjuste>
          )}

          {podeZerar && (
            <BotaoAjuste onClick={() => setConfirmarZerar(true)} disabled={zerandoHoras} $danger title="Zerar saldo de horas de todos">
              <FiTrash2 size={15} />
              Zerar Horas de Todos
            </BotaoAjuste>
          )}

          <BotaoAjuste $sincronizar onClick={handleSincronizar} disabled={sincronizando}>
            <FiRefreshCw size={15} className={sincronizando ? "spin" : ""} />
            {sincronizando ? "Sinc..." : "Sincronizar"}
          </BotaoAjuste>

          <GrupoExportar>
            <BotaoExportar $csv onClick={handleExportarCSV}>
              <FiFile size={15} />
              CSV
            </BotaoExportar>
          </GrupoExportar>
        </FiltrosPeriodo>
      </Topo>

      {/* ── Tabela de saldos ── */}
      <TabelaContainer>
        <TabelaStyled>
          <thead>
            <tr>
              <th style={{ width: 32 }}></th>
              <th>Funcionário</th>
              <th>Total Trabalhado</th>
              <th>Saldo Auto</th>
              <th>Ajustes</th>
              <th>Saldo Total (h)</th>
              <th>Saldo Total (d)</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {colaboradores.length === 0 && (
              <tr>
                <td colSpan={8} style={{ textAlign: "center", color: "#666", padding: 32 }}>
                  Nenhum funcionário cadastrado.
                </td>
              </tr>
            )}
            {resumoPorFunc.map(({ func, dias, lancamentosValidos, totalTrabalhadoMinutos, totalEsperadoMinutos, somaAutoMinutos, somaManualMinutos, saldoTotal, mediaTrabalhadaDia, saldoTotalDias }) => {
              const temJornadaSemanal = !!func.jornadas;
              const temJornadaLegada = !!func.jornada?.entrada && !!func.jornada?.saida;
              const lblJornada = temJornadaSemanal
                ? "Semanal (Ver perfil)"
                : (temJornadaLegada ? `${func.jornada.entrada} - ${func.jornada.saida}` : "Sem jornada");
              const isExpandido = expandido === func.id;

              return (
                <React.Fragment key={func.id}>
                  <TrPrincipal
                    $expandido={isExpandido}
                    onClick={() => setExpandido(isExpandido ? null : func.id)}
                  >
                    <td>
                      <ChevronIcon>
                        {isExpandido ? <FiChevronDown size={14} /> : <FiChevronRight size={14} />}
                      </ChevronIcon>
                    </td>
                    <td>
                      <NomeFunc>{func.nome}</NomeFunc>
                      <small style={{ display: "block", fontSize: 10, color: "#666" }}>
                        {lblJornada}
                      </small>
                    </td>
                    <td>
                      <DuracaoTexto>{formatarDuracao(totalTrabalhadoMinutos)}</DuracaoTexto>
                    </td>
                    <td>
                      {temJornadaSemanal || temJornadaLegada
                        ? <SaldoBadge $positivo={somaAutoMinutos >= 0}>{formatarSaldo(somaAutoMinutos)}</SaldoBadge>
                        : <SemDados>—</SemDados>
                      }
                    </td>
                    <td>
                      <SaldoBadge $positivo={somaManualMinutos >= 0} $neutro={somaManualMinutos === 0}>
                        {formatarSaldo(somaManualMinutos)}
                      </SaldoBadge>
                    </td>
                    <td>
                      <SaldoTotal $positivo={saldoTotal >= 0}>
                        {formatarSaldo(saldoTotal)}
                      </SaldoTotal>
                    </td>
                    <td>
                      <SaldoDias $positivo={saldoTotalDias >= 0}>
                        {saldoTotalDias >= 0 ? "+" : ""}{saldoTotalDias.toFixed(1)}d
                      </SaldoDias>
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                        <BtnAjusteLinha
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!podeAjustar) return toast.error("Sem permissão para lançar ajustes.");
                            abrirModal(func.id);
                          }}
                          style={!podeAjustar ? { opacity: 0.5 } : {}}
                          title={!podeAjustar ? "Sem permissão para ajuste" : "Lançar ajuste manual"}
                        >
                          <FiPlus size={12} /> Ajuste
                        </BtnAjusteLinha>
                        {podeZerar && (
                          <BtnAjusteLinha $danger onClick={(e) => { e.stopPropagation(); setConfirmarZerarFunc({ aberto: true, funcId: func.id, funcNome: func.nome }); }} title="Zerar saldo acumulado">
                            <FiTrash2 size={12} /> Zerar
                          </BtnAjusteLinha>
                        )}
                      </div>
                    </td>
                  </TrPrincipal>

                  {/* ── Detalhe diário ── */}
                  {isExpandido && (
                    <TrDetalhe>
                      <td colSpan={8}>
                        <DetalheContainer>
                          <DetalheHeader>
                            <FiCalendar size={14} />
                            Detalhamento diário — {meses[mesSelecionado]} {anoSelecionado}
                          </DetalheHeader>
                          {dias.length === 0 ? (
                            <SemRegistros>Nenhum registro de ponto neste período.</SemRegistros>
                          ) : (
                            <TabelaDetalhe>
                              <thead>
                                <tr>
                                  <th>Data</th>
                                  {temPonto('entrada') && <th>Entrada</th>}
                                  {temPonto('saida') && <th>Saída</th>}
                                  <th>Trabalhado</th>
                                  <th>Esperado</th>
                                  <th>Diferença</th>
                                  <th>Status</th>
                                  <th style={{ width: 40 }}></th>
                                </tr>
                              </thead>
                              <tbody>
                                {dias.map((dia) => {
                                  const temGeoEntrada = !!dia.ponto_indices?.entrada?.geolocation?.lat;
                                  const temGeoSaida = !!dia.ponto_indices?.saida?.geolocation?.lat;
                                  const temGeoNoDia = temGeoEntrada || temGeoSaida || !!dia.pontosOriginal?.some(p => p.geolocation?.lat);

                                  return (
                                    <tr key={dia.dataKey}>
                                      <td>{safeFormat(dia.data, "dd/MM/yyyy")}</td>
                                      {temPonto('entrada') && (
                                        <td>
                                          {dia.ponto_indices.entrada ? (
                                            <TimeWrapper>
                                              {safeFormat(dia.ponto_indices.entrada.time, "HH:mm")}
                                              {dia.ponto_indices.entrada.foiJustificado && <IconJustificado title="Horário Justificado" />}
                                              {temGeoEntrada && (
                                                <IconePinGeo
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    setModalMapaDia({ aberto: true, dia, func });
                                                  }}
                                                  title="Ver localização GPS da entrada"
                                                >
                                                  <FiMapPin size={11} />
                                                </IconePinGeo>
                                              )}
                                            </TimeWrapper>
                                          ) : "—"}
                                        </td>
                                      )}
                                      {temPonto('saida') && (
                                        <td>
                                          {dia.ponto_indices.saida ? (
                                            <TimeWrapper>
                                              {safeFormat(dia.ponto_indices.saida.time, "HH:mm")}
                                              {dia.ponto_indices.saida.foiJustificado && <IconJustificado title="Horário Justificado" />}
                                              {temGeoSaida && (
                                                <IconePinGeo
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    setModalMapaDia({ aberto: true, dia, func });
                                                  }}
                                                  title="Ver localização GPS da saída"
                                                >
                                                  <FiMapPin size={11} />
                                                </IconePinGeo>
                                              )}
                                            </TimeWrapper>
                                          ) : "—"}
                                        </td>
                                      )}
                                      <td>{formatarDuracao(dia.minutosTrabalhados)}</td>
                                      <td>{dia.minutosEsperados !== null ? formatarDuracao(dia.minutosEsperados) : "—"}</td>
                                      <td>
                                        {dia.diferenca !== null
                                          ? <DifBadge $positivo={dia.diferenca >= 0}>{formatarSaldo(dia.diferenca)}</DifBadge>
                                          : <SemDados>—</SemDados>
                                        }
                                      </td>
                                      <td>
                                        <StatusBadge
                                          $ok={dia.status === "Ok"}
                                          $justificado={dia.status !== "Ok" && dia.status !== "Incompleto" && dia.status !== "Falta"}
                                        >
                                          {dia.status === "Ok" ? (
                                            <FiCheckCircle size={12} />
                                          ) : (dia.status !== "Incompleto" && dia.status !== "Falta") ? (
                                            <FiAlertTriangle size={12} />
                                          ) : (
                                            <FiAlertCircle size={12} />
                                          )}
                                          {dia.status}
                                        </StatusBadge>
                                      </td>
                                      <td style={{ width: 100 }}>
                                        <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                          {temGeoNoDia && (
                                            <BtnIconeTabela
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setModalMapaDia({ aberto: true, dia, func });
                                              }}
                                              title="Ver localização das batidas no mapa (GPS)"
                                              style={{ color: '#2f81f7', borderColor: 'rgba(47, 129, 247, 0.3)', background: 'rgba(47, 129, 247, 0.08)' }}
                                            >
                                              <FiMapPin size={14} />
                                            </BtnIconeTabela>
                                          )}
                                          {podeEditarDia && (
                                            <BtnIconeTabela
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setDadosEditPonto({
                                                  userId: func.id,
                                                  userName: func.nome,
                                                  data: dia.data,
                                                  dataKey: dia.dataKey,
                                                  ponto_indices: dia.ponto_indices || {},
                                                  pontos: dia.pontosOriginal || []
                                                });
                                                setModalEditPontoAberto(true);
                                              }}
                                              title="Editar batidas do dia"
                                            >
                                              <FiEdit2 size={14} />
                                            </BtnIconeTabela>
                                          )}
                                          {podeExcluir && (
                                            <BtnIconeTabela
                                              $danger
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setConfirmarExclusaoDia({
                                                  aberto: true,
                                                  userId: func.id,
                                                  dataKey: dia.dataKey,
                                                  userName: func.nome
                                                });
                                              }}
                                              title="Excluir todos os registros do dia"
                                            >
                                              <FiTrash2 size={14} />
                                            </BtnIconeTabela>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </TabelaDetalhe>
                          )}

                          {/* Ajustes manuais no período (Acordeon) */}
                          {Array.isArray(lancamentosValidos) && lancamentosValidos.length > 0 && (
                            <AjustesManualSection>
                              <AcordeonAjustesHeader
                                type="button"
                                $aberto={!!ajustesExpandidos[func.id]}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setAjustesExpandidos((prev) => ({
                                    ...prev,
                                    [func.id]: !prev[func.id]
                                  }));
                                }}
                              >
                                <AcordeonAjustesTitulo>
                                  <FiPlus size={14} />
                                  <span>Ajustes Manuais no Período</span>
                                  <BadgeQtdAjustes>{lancamentosValidos.length}</BadgeQtdAjustes>
                                </AcordeonAjustesTitulo>
                                <AcordeonAjustesChevron $aberto={!!ajustesExpandidos[func.id]}>
                                  <span>{ajustesExpandidos[func.id] ? "Recolher" : "Expandir"}</span>
                                  <FiChevronDown size={16} />
                                </AcordeonAjustesChevron>
                              </AcordeonAjustesHeader>
                              {ajustesExpandidos[func.id] && (
                                <AcordeonAjustesConteudo>
                                  <TabelaDetalhe>
                                    <thead>
                                      <tr>
                                        <th>Tipo</th>
                                        <th>Valor</th>
                                        <th>Descrição</th>
                                        <th style={{ width: 40, textAlign: "center" }}></th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {lancamentosValidos
                                        .map((l) => (
                                          <tr key={l.id}>
                                            <td>
                                              <DifBadge $positivo={l.tipo === "CREDITO"} $neutro={l.minutos === 0}>
                                                {l.minutos === 0 ? <FiClock size={12} /> : l.tipo === "CREDITO" ? <FiTrendingUp size={12} /> : <FiTrendingDown size={12} />}
                                                {l.origem === "JUSTIFICATIVA_APROVADA" ? "Justificativa" : (l.tipo === "CREDITO" ? "Crédito" : "Débito")}
                                              </DifBadge>
                                            </td>
                                            <td>
                                              <SaldoBadge $positivo={l.tipo === "CREDITO"} $neutro={l.minutos === 0}>
                                                {l.minutos === 0 ? "" : (l.tipo === "CREDITO" ? "+" : "-")}{formatarDuracao(l.minutos)}
                                              </SaldoBadge>
                                            </td>
                                            <td style={{ fontSize: 12, color: "inherit", opacity: 0.78 }}>{l.descricao}</td>
                                            <td style={{ textAlign: "center" }}>
                                              <BtnAjusteLinha
                                                style={{ color: "#e74c3c", borderColor: "transparent", padding: 4 }}
                                                onClick={(e) => { e.stopPropagation(); setConfirmarExclusao({ aberto: true, id: l.id }); }}
                                                title="Excluir ajuste"
                                              >
                                                <FiTrash2 size={14} />
                                              </BtnAjusteLinha>
                                            </td>
                                          </tr>
                                        ))
                                      }
                                    </tbody>
                                  </TabelaDetalhe>
                                </AcordeonAjustesConteudo>
                              )}
                            </AjustesManualSection>
                          )}
                        </DetalheContainer>
                      </td>
                    </TrDetalhe>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </TabelaStyled>
      </TabelaContainer>

      {/* ── Modal de Ajuste Manual ── */}
      {modalAberto && (
        <Overlay>
          <ModalBox>
            <ModalTopo>
              <ModalTitulo><FiClock size={16} /> Ajuste Manual de Banco de Horas</ModalTitulo>
              <FecharBtn onClick={() => setModalAberto(false)}><FiX size={18} /></FecharBtn>
            </ModalTopo>
            <ModalInfo>Use para registrar correções pontuais: feriados trabalhados, horas acordadas extra, etc.</ModalInfo>

            <Form onSubmit={handleLancar}>
              <Campo>
                <label>Funcionário</label>
                <SeletorAcordeao
                  opcoes={colaboradores.map(f => ({ value: f.id, label: f.nome }))}
                  value={funcSelecionado}
                  onChange={(val) => setFuncSelecionado(val)}
                />
              </Campo>

              <Campo>
                <label>Tipo</label>
                <TipoSelector>
                  <TipoOption $ativo={tipo === "CREDITO"} onClick={() => setTipo("CREDITO")} type="button">
                    <FiPlus size={14} /> Crédito (horas a receber)
                  </TipoOption>
                  <TipoOption $ativo={tipo === "DEBITO"} $danger onClick={() => setTipo("DEBITO")} type="button">
                    <FiMinus size={14} /> Débito (horas devidas)
                  </TipoOption>
                </TipoSelector>
              </Campo>

              <Campo>
                <label>Quantidade</label>
                <GradeQuantidade>
                  <div>
                    <input type="number" min="0" max="999" value={horas} onChange={(e) => setHoras(e.target.value)} placeholder="0" />
                    <span>horas</span>
                  </div>
                  <div>
                    <input type="number" min="0" max="59" value={minutos} onChange={(e) => setMinutos(e.target.value)} placeholder="0" />
                    <span>minutos</span>
                  </div>
                </GradeQuantidade>
              </Campo>

              <Campo>
                <label>Descrição / Motivo</label>
                <input
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder="Ex: Feriado trabalhado 12/02"
                />
              </Campo>

              <Rodape>
                <BtnGhost type="button" onClick={() => setModalAberto(false)}>Cancelar</BtnGhost>
                <BtnPrimary disabled={carregando}>
                  {carregando ? "Lançando..." : "Confirmar Ajuste"}
                </BtnPrimary>
              </Rodape>
            </Form>
          </ModalBox>
        </Overlay>
      )}
      {/* ── Modal de Ajuste de Intervalo (Master) ── */}
      {isSuperAdmin && modalIntervaloAberto && (
        <ModalAjusteIntervalo
          aberto={modalIntervaloAberto}
          onFechar={() => setModalIntervaloAberto(false)}
          colaboradores={colaboradores}
          companyId={perfil?.companyId}
        />
      )}

      {/* ── Modal de Confirmação (Excluir Ajuste) ── */}
      <ModalConfirmacao
        aberto={confirmarExclusao.aberto}
        onFechar={() => setConfirmarExclusao({ aberto: false, id: null })}
        onConfirmar={handleExcluirLancamento}
        titulo="Excluir Ajuste"
        mensagem="Certeza que deseja excluir este ajuste manual? Essa ação não pode ser desfeita e o banco de horas será recalculado."
        perigoso={true}
        textoConfirmar="Excluir"
      />

      {/* ── Modal Confirmação (Zerar Horas de Todos) ── */}
      <ModalConfirmacao
        aberto={confirmarZerar}
        onFechar={() => setConfirmarZerar(false)}
        onConfirmar={handleZerarTodasHoras}
        titulo="Zerar Horas de Todos no Firestore"
        mensagem="Tem certeza de que deseja zerar o saldo de horas de TODOS os colaboradores? Todos os lançamentos manuais no Firestore serão apagados e o saldo será resetado para zero a partir de agora."
        perigoso={true}
        textoConfirmar="Zerar Banco de Horas de Todos"
        carregando={zerandoHoras}
      />

      {/* ── Modal Confirmação (Zerar Horas Individual) ── */}
      <ModalConfirmacao
        aberto={confirmarZerarFunc.aberto}
        onFechar={() => setConfirmarZerarFunc({ aberto: false, funcId: null, funcNome: null })}
        onConfirmar={handleZerarHorasFunc}
        titulo={`Zerar Horas de ${confirmarZerarFunc.funcNome}`}
        mensagem={`Tem certeza de que deseja zerar o saldo de horas de ${confirmarZerarFunc.funcNome}? Os lançamentos manuais no Firestore serão excluídos e o saldo recomeçará do zero.`}
        perigoso={true}
        textoConfirmar="Zerar Saldo do Colaborador"
        carregando={zerandoHoras}
      />

      {/* ── Modal de Edição de Ponto (Master) ── */}
      {modalEditPontoAberto && dadosEditPonto && (
        <ModalEditarPonto
          aberto={modalEditPontoAberto}
          onFechar={() => { setModalEditPontoAberto(false); setDadosEditPonto(null); }}
          registro={dadosEditPonto}
          userId={dadosEditPonto.userId}
          companyId={perfil?.companyId}
        />
      )}

      {/* Modal de Ações do Dia (Abonar / Excluir) */}
      {confirmarExclusaoDia.aberto && (
        <Overlay>
          <ModalBox style={{ maxWidth: 420 }}>
            <ModalHeader>
              <ModalTitulo>Ações para o dia {confirmarExclusaoDia.dataKey?.split('-').reverse().join('/')}</ModalTitulo>
              <BtnFecharModal onClick={() => setConfirmarExclusaoDia({ aberto: false, userId: null, dataKey: null, userName: null })}>
                <FiX size={18} />
              </BtnFecharModal>
            </ModalHeader>
            <div style={{ padding: '20px 24px' }}>
              <p style={{ color: '#8d8d99', fontSize: 13, marginBottom: 20, lineHeight: 1.5 }}>
                Funcionário: <strong style={{ color: '#e1e1e6' }}>{confirmarExclusaoDia.userName}</strong>
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <BtnAbonar type="button" onClick={handleAbonarDia}>
                  <FiCheckCircle size={18} />
                  <div>
                    <strong>Abonar Falta</strong>
                    <span>Marcar como dia sem falta (abonado)</span>
                  </div>
                </BtnAbonar>
                <BtnExcluirDia type="button" onClick={handleExcluirDia}>
                  <FiTrash2 size={18} />
                  <div>
                    <strong>Excluir Registros</strong>
                    <span>Apaga todos os pontos deste dia</span>
                  </div>
                </BtnExcluirDia>
              </div>
            </div>
          </ModalBox>
        </Overlay>
      )}

      {/* ── Modal Mapa das Batidas do Dia (GPS) ── */}
      <ModalMapaDiaPonto
        aberto={modalMapaDia.aberto}
        onFechar={() => setModalMapaDia({ aberto: false, dia: null, func: null })}
        dia={modalMapaDia.dia}
        funcionario={modalMapaDia.func}
      />
    </>
  );
}

/* ─── STYLED COMPONENTS ──────────────────────────────────────────────────────── */

const IconePinGeo = styled.button`
  background: rgba(47, 129, 247, 0.12);
  border: 1px solid rgba(47, 129, 247, 0.3);
  color: #2f81f7;
  border-radius: 4px;
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  margin-left: 5px;
  padding: 0;
  transition: all 0.2s;

  &:hover {
    background: #2f81f7;
    color: #fff;
    transform: scale(1.15);
  }
`;

const Topo = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  margin-bottom: 20px;
`;

const TituloBloco = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  h2 { margin: 0; font-size: 22px; font-weight: 700; color: ${({ theme }) => theme.cores.texto};}
  svg { color: ${({ theme }) => theme.cores.azul}; flex-shrink: 0; }
`;

const Subtitulo = styled.span`
  font-size: 12px;
  color: #666;
  font-weight: 400;
  margin-left: 4px;
`;

const FiltrosPeriodo = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
`;

const SeletorWrapper = styled.div`
  width: ${({ $small }) => $small ? "100px" : "150px"};
  
  @media (max-width: 600px) {
    width: 100%;
  }
`;

const SelectPill = styled.select`
  display: none; // Desativado em favor do SeletorAcordeao
`;

const BotaoAjuste = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 16px;
  height: 38px;
  background: ${({ theme, $sincronizar, $danger, $purple }) =>
    $danger ? "#e74c3c" :
      $purple ? "#8e44ad" :
        $sincronizar ? theme.cores.sucesso :
          theme.cores.azul};
  color: #fff;
  font-weight: 700;
  border: 0;
  border-radius: 12px;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.2s;
  &:hover { opacity: 0.85; transform: translateY(-1px); }
  &:disabled { opacity: 0.6; cursor: not-allowed; }

  .spin {
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    100% { transform: rotate(360deg); }
  }
`;

const GrupoExportar = styled.div`
  display: flex;
  gap: 8px;
  margin-left: 4px;
`;

const BotaoExportar = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 14px;
  height: 38px;
  background: ${({ theme, $csv }) => $csv ? "rgba(46, 204, 113, 0.15)" : theme.cores.superficie};
  color: ${({ theme, $csv }) => $csv ? "#2ecc71" : theme.cores.texto};
  font-weight: 700;
  border: 1px solid ${({ theme, $csv }) => $csv ? "rgba(46, 204, 113, 0.3)" : theme.cores.borda};
  border-radius: 12px;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.2s;

  &:hover { 
    background: ${({ $csv }) => $csv ? "rgba(46, 204, 113, 0.25)" : "rgba(255,255,255,0.05)"};
    transform: translateY(-1px);
  }

  svg { opacity: 0.8; }
`;

const TabelaContainer = styled.div`
  background: ${({ theme }) => theme.cores.superficie2};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 16px;
  overflow-x: auto;
`;

const TabelaStyled = styled.table`
  width: 100%;
  border-collapse: collapse;

  th, td {
    padding: 13px 16px;
    text-align: left;
    white-space: nowrap;
  }

  th {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: ${({ theme }) => theme.cores.texto2};
    border-bottom: 1px solid ${({ theme }) => theme.cores.borda};
  }
`;

const TrPrincipal = styled.tr`
  cursor: pointer;
  transition: background 0.15s;
  background: ${({ $expandido, theme }) => $expandido ? theme.cores.superficie + "55" : "transparent"};

  &:hover { background: ${({ theme }) => theme.cores.superficie}55; }
  &:not(:last-child) td { border-bottom: 1px solid ${({ theme }) => theme.cores.borda}22; }
`;

const TrDetalhe = styled.tr`
  background: ${({ theme }) => theme.cores.fundo}44;
  td { border-bottom: 1px solid ${({ theme }) => theme.cores.borda}; }
`;

const ChevronIcon = styled.div`
  color: ${({ theme }) => theme.cores.texto2};
  display: flex;
  align-items: center;
`;

const NomeFunc = styled.span`
  font-weight: 600;
  font-size: 14px;
`;

const DuracaoTexto = styled.span`
  font-size: 13px;
  color: ${({ theme }) => theme.cores.texto};
`;

const JornadaTag = styled.span`
  font-size: 12px;
  background: ${({ theme }) => theme.cores.superficie};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  padding: 3px 10px;
  border-radius: 8px;
`;

const SemJornada = styled.span`
  font-size: 12px;
  color: #666;
  font-style: italic;
`;

const DiasCount = styled.span`
  font-size: 13px;
  color: ${({ theme }) => theme.cores.texto2};
`;

const SemDados = styled.span`
  color: #555;
  font-size: 13px;
`;

const SaldoBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 700;
  background: ${({ $positivo, $neutro }) =>
    $neutro ? "rgba(100,100,100,0.12)" :
      $positivo ? "rgba(46, 204, 113, 0.12)" : "rgba(231, 76, 60, 0.12)"};
  color: ${({ $positivo, $neutro }) =>
    $neutro ? "#888" :
      $positivo ? "#2ecc71" : "#e74c3c"};
`;

const SaldoTotal = styled.span`
  display: inline-flex;
  align-items: center;
  padding: 5px 12px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 900;
  background: ${({ $positivo }) => $positivo ? "rgba(46,204,113,0.15)" : "rgba(231,76,60,0.15)"};
  color: ${({ $positivo }) => $positivo ? "#2ecc71" : "#e74c3c"};
  border: 1px solid ${({ $positivo }) => $positivo ? "rgba(46,204,113,0.3)" : "rgba(231,76,60,0.3)"};
`;

const SaldoDias = styled.span`
  font-size: 13px;
  font-weight: 700;
  color: ${({ $positivo }) => $positivo ? "#2ecc71" : "#e74c3c"};
  background: ${({ $positivo }) => $positivo ? "rgba(46, 204, 113, 0.08)" : "rgba(231, 76, 60, 0.08)"};
  padding: 3px 8px;
  border-radius: 6px;
`;

const BtnAjusteLinha = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 1px solid ${({ theme, $danger }) => $danger ? "rgba(231,76,60,0.4)" : theme.cores.borda};
  background: transparent;
  color: ${({ theme, $danger }) => $danger ? "#e74c3c" : theme.cores.texto2};
  border-radius: 8px;
  font-size: 11px;
  cursor: pointer;
  transition: all 0.15s;
  &:hover {
    border-color: ${({ theme, $danger }) => $danger ? "#e74c3c" : theme.cores.azul};
    color: ${({ theme, $danger }) => $danger ? "#e74c3c" : theme.cores.azul};
    background: ${({ $danger }) => $danger ? "rgba(231,76,60,0.1)" : "transparent"};
  }
`;

/* ── Detalhe ── */

const DetalheContainer = styled.div`
  padding: 16px 20px 20px;
`;

const DetalheHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 700;
  color: ${({ theme }) => theme.cores.texto2};
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin-bottom: 12px;
`;

const SemRegistros = styled.p`
  color: #555;
  font-size: 13px;
  margin: 0;
  padding: 8px 0;
`;

const TabelaDetalhe = styled.table`
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  background: ${({ theme }) => theme.cores.fundo}66;
  border-radius: 10px;
  overflow: hidden;

  th, td {
    padding: 9px 12px;
    text-align: left;
    white-space: nowrap;
  }
  th {
    color: ${({ theme }) => theme.cores.texto2};
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    border-bottom: 1px solid ${({ theme }) => theme.cores.borda}55;
  }
  tr:not(:last-child) td { border-bottom: 1px solid ${({ theme }) => theme.cores.borda}33; }
`;

const DifBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 700;
  background: ${({ $positivo }) => $positivo ? "rgba(46,204,113,0.12)" : "rgba(231,76,60,0.12)"};
  color: ${({ $positivo }) => $positivo ? "#2ecc71" : "#e74c3c"};
`;

const StatusBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
  background: ${({ $ok, $justificado }) =>
    $ok ? "rgba(46,204,113,0.1)" :
      $justificado ? "rgba(241, 196, 15, 0.15)" :
        "rgba(231,76,60,0.1)"};
  color: ${({ $ok, $justificado }) =>
    $ok ? "#2ecc71" :
      $justificado ? "#f1c40f" :
        "#e74c3c"};
`;

const TimeWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;

const IconJustificado = () => (
  <FiAlertCircle size={10} style={{ color: '#f1c40f' }} />
);

const AjustesManualSection = styled.div`
  margin-top: 16px;
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 12px;
  overflow: hidden;
  background: ${({ theme }) => theme.cores.superficie2};
`;

const AcordeonAjustesHeader = styled.button`
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  background: transparent;
  border: 0;
  border-bottom: ${({ $aberto, theme }) => ($aberto ? `1px solid ${theme.cores.borda}` : "none")};
  color: ${({ theme }) => theme.cores.texto};
  cursor: pointer;
  transition: background 0.15s ease;

  &:hover {
    background: ${({ theme }) => theme.cores.destaqueHover};
  }
`;

const AcordeonAjustesTitulo = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 700;
  color: ${({ theme }) => theme.cores.texto2};
  text-transform: uppercase;
  letter-spacing: 0.5px;
`;

const BadgeQtdAjustes = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 800;
  background: ${({ theme }) => theme.cores.azul}20;
  color: ${({ theme }) => theme.cores.azul};
`;

const AcordeonAjustesChevron = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
  color: ${({ theme }) => theme.cores.texto2};

  svg {
    transition: transform 0.2s ease;
    transform: rotate(${({ $aberto }) => ($aberto ? "180deg" : "0deg")});
  }
`;

const AcordeonAjustesConteudo = styled.div`
  padding: 8px;
`;

/* ── Modal ── */

const Overlay = styled.div`
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.6);
  display: grid;
  place-items: center;
  padding: 16px;
  z-index: 999;
`;

const ModalBox = styled.div`
  width: 100%;
  max-width: 480px;
  background: ${({ theme }) => theme.cores.superficie2};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 20px;
  box-shadow: 0 24px 40px rgba(0, 0, 0, 0.6);
  overflow: hidden;
`;

const ModalTopo = styled.div`
  padding: 16px 16px 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

const ModalTitulo = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 800;
  font-size: 15px;
`;

const ModalInfo = styled.p`
  margin: 0 16px 4px;
  font-size: 12px;
  color: ${({ theme }) => theme.cores.texto2};
  line-height: 1.5;
`;

const FecharBtn = styled.button`
  border: 1px solid ${({ theme }) => theme.cores.borda};
  background: ${({ theme }) => theme.cores.superficie};
  color: ${({ theme }) => theme.cores.texto2};
  height: 34px;
  width: 34px;
  border-radius: 10px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
`;

const Form = styled.form`
  padding: 10px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

const Campo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;

  label {
    font-size: 12px;
    color: ${({ theme }) => theme.cores.texto2};
    font-weight: 600;
  }

  input, select {
    height: 44px;
    padding: 0 12px;
    border-radius: 10px;
    border: 1px solid ${({ theme }) => theme.cores.borda};
    background: ${({ theme }) => theme.cores.superficie};
    color: ${({ theme }) => theme.cores.texto};
    outline: none;
    font-size: 14px;
  }

  select { cursor: pointer; }
`;

const TipoSelector = styled.div`
  display: flex;
  gap: 8px;
`;

const TipoOption = styled.button`
  flex: 1;
  height: 40px;
  border: 1px solid ${({ $ativo, $danger, theme }) =>
    $ativo ? ($danger ? "#e74c3c" : theme.cores.azul) : theme.cores.borda};
  border-radius: 10px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: all 0.2s;
  background: ${({ $ativo, $danger }) =>
    $ativo ? ($danger ? "rgba(231,76,60,0.15)" : "rgba(79,172,254,0.15)") : "transparent"};
  color: ${({ $ativo, $danger, theme }) =>
    $ativo ? ($danger ? "#e74c3c" : theme.cores.azul) : theme.cores.texto2};
`;

const GradeQuantidade = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;

  div {
    display: flex;
    align-items: center;
    gap: 8px;

    input { width: 100%; text-align: center; }
    span { font-size: 12px; color: ${({ theme }) => theme.cores.texto2}; white-space: nowrap; }
  }
`;

const Rodape = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 4px;
`;

const BtnGhost = styled.button`
  height: 42px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid ${({ theme }) => theme.cores.borda};
  background: transparent;
  color: ${({ theme }) => theme.cores.texto2};
  font-weight: 700;
  cursor: pointer;
`;

const BtnPrimary = styled.button`
  height: 42px;
  padding: 0 20px;
  border-radius: 999px;
  border: 0;
  background: ${({ theme }) => theme.cores.azul};
  color: #fff;
  font-weight: 700;
  cursor: pointer;
  opacity: ${({ disabled }) => (disabled ? 0.6 : 1)};
`;

const BtnIconeTabela = styled.button`
  width: 30px;
  height: 30px;
  border-radius: 8px;
  border: 1px solid ${({ theme }) => theme.cores.borda};
  background: transparent;
  color: ${({ $danger, theme }) => $danger ? (theme.cores.perigo || '#eb4d4b') : (theme.cores.azul || '#2f81f7')};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s;
  &:hover {
    background: ${({ $danger }) => $danger ? 'rgba(235,77,75,0.15)' : 'rgba(47,129,247,0.15)'};
    border-color: ${({ $danger, theme }) => $danger ? (theme.cores.perigo || '#eb4d4b') : (theme.cores.azul || '#2f81f7')};
  }
`;

const ModalHeader = styled.div`
  padding: 20px 24px;
  border-bottom: 1px solid ${({ theme }) => theme.cores.borda};
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

const BtnFecharModal = styled.button`
  background: transparent;
  border: 0;
  color: ${({ theme }) => theme.cores.texto2};
  cursor: pointer;
  display: flex;
  &:hover { color: ${({ theme }) => theme.cores.texto}; }
`;

const BtnAbonar = styled.button`
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  padding: 16px;
  border-radius: 12px;
  border: 1px solid rgba(46,204,113,0.2);
  background: rgba(46,204,113,0.06);
  color: #2ecc71;
  cursor: pointer;
  transition: all 0.2s;
  text-align: left;
  svg { flex-shrink: 0; }
  div { display: flex; flex-direction: column; gap: 2px; }
  strong { font-size: 14px; font-weight: 700; }
  span { font-size: 12px; opacity: 0.7; }
  &:hover { background: rgba(46,204,113,0.12); border-color: rgba(46,204,113,0.4); }
`;

const BtnExcluirDia = styled.button`
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  padding: 16px;
  border-radius: 12px;
  border: 1px solid rgba(235,77,75,0.2);
  background: rgba(235,77,75,0.06);
  color: #eb4d4b;
  cursor: pointer;
  transition: all 0.2s;
  text-align: left;
  svg { flex-shrink: 0; }
  div { display: flex; flex-direction: column; gap: 2px; }
  strong { font-size: 14px; font-weight: 700; }
  span { font-size: 12px; opacity: 0.7; }
  &:hover { background: rgba(235,77,75,0.12); border-color: rgba(235,77,75,0.4); }
`;
