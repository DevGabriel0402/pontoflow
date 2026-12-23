import React from "react";
import styled from "styled-components";
import TabbarMobile from "../../components/TabbarMobile";
import { useAuth } from "../../contexts/AuthContexto";
import { useConfig } from "../../contexts/ConfigContexto";
import { useClock } from "../../hooks/useClock";
import { usePonto } from "../../hooks/usePonto";
import { toast } from "react-hot-toast";
import { GoPasskeyFill } from "react-icons/go";
import { FiShield, FiClock, FiMap, FiAlertTriangle, FiMapPin, FiCamera, FiRefreshCw, FiCheckCircle, FiLogOut, FiSun, FiCalendar, FiPlusCircle } from "react-icons/fi";
import { useSync } from "../../hooks/useSync";
import { useHistoricoPontos } from "../../hooks/useHistoricoPontos";
import { obterFila } from "../../services/offlineQueue";
import { startOfToday, isSameDay, isWeekend, format, differenceInCalendarDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import ModalTrocaSenha from "../../components/colaborador/ModalTrocaSenha";
import ModalMapaPonto from "../../components/ModalMapaPonto";
import ModalConsentimentoGPS from "../../components/colaborador/ModalConsentimentoGPS";
import ModalPontosSemSaida from "../../components/colaborador/ModalPontosSemSaida";
import ModalJustificativa from "../../components/colaborador/ModalJustificativa";
import ModalConfirmarPonto from "../../components/colaborador/ModalConfirmarPonto";
import ModalNovaAtualizacao from "../../components/ModalNovaAtualizacao";
import ModalAvisoColaborador from "../../components/colaborador/ModalAvisoColaborador";
import LoadingGlobal from "../../components/LoadingGlobal";
import { useSaldoBancoHoras } from "../../hooks/useSaldoBancoHoras";
import { useJustificativas } from "../../hooks/useJustificativas";
import { formatarSaldo, horaParaMin, isNovaJornada40hVigente, resolverJornadaDoDia, reduzirJornadaPara40h } from "../../utils/pontoUtils";
import { useNotificacoes } from "../../hooks/useNotificacoes";
import NotificationBadge from "../../components/colaborador/NotificationBadge";
import ModalNotificacoes from "../../components/colaborador/ModalNotificacoes";
import BotaoTema from "../../components/BotaoTema";
import { verificarAtrasosFn } from "../../services/funcoes";

const TIPOS = {
  ENTRADA: "ENTRADA",
  SAIDA: "SAIDA",
  INICIO_INTERVALO: "INICIO_INTERVALO",
  FIM_INTERVALO: "FIM_INTERVALO",
};

function formatarTempoHms(totalSegundos) {
  const abs = Math.max(0, Math.floor(totalSegundos));
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  return `${h.toString().padStart(2, "0")}h ${m.toString().padStart(2, "0")}m ${s.toString().padStart(2, "0")}s`;
}

function formatarTempoHm(totalSegundos) {
  const abs = Math.max(0, Math.floor(totalSegundos));
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  return `${h}h ${m.toString().padStart(2, "0")}min`;
}

/** 
 * Helper para pegar a data do ponto 
 */
function getDataPonto(p) {
  if (p?.dataHoraOriginal) return new Date(p.dataHoraOriginal);
  if (p?.criadoEmLocal) return new Date(p.criadoEmLocal);
  if (p?.criadoEm?.toDate) return p.criadoEm.toDate();
  if (p?.criadoEm) return new Date(p.criadoEm);
  return null;
}

export default function HomeColaborador() {
  const { usuario, perfil, isAdmin, logout, recarregarPerfil, temModulo, empresaConfig } = useAuth();
  const { config } = useConfig();
  const permitirFolgaCompensatoria = config?.regras?.permitirFolgaCompensatoria !== false;
  const { hora, data, agora } = useClock();

  const corPrimaria = empresaConfig?.config?.visual?.corPrimaria || "#4facfe";
  const logoUrl = empresaConfig?.config?.visual?.logoUrl || "/icons/pwa-512x512.png";
  const { pendentes, online, sincronizando, syncAgora } = useSync();
  const { itens: historico, carregando: carregandoHist } = useHistoricoPontos(usuario?.uid);
  const { registrarPonto, validarLocal, validacao, carregandoGeo } = usePonto();
  const { saldoMinutos, saldoDias, dias, carregando: carregandoSaldo } = useSaldoBancoHoras(usuario?.uid, perfil);
  const { notificacoes, naoLidasCount, marcarComoLida, marcarTodasComoLidas, excluirNotificacao } = useNotificacoes(usuario?.uid);
  const { itens: justificativas } = useJustificativas(usuario?.uid);

  const [checou, setChecou] = React.useState(false);
  const [modalTrocaSenhaAberto, setModalTrocaSenhaAberto] = React.useState(false);
  const [pontoParaMapa, setPontoParaMapa] = React.useState(null);
  const [permissaoGPS, setPermissaoGPS] = React.useState("prompt");
  const [showConsentModal, setShowConsentModal] = React.useState(false);
  const [tipoSelecionado, setTipoSelecionado] = React.useState(null);
  const [modalFaceAberto, setModalFaceAberto] = React.useState(false);
  const [modalNotificacoesAberto, setModalNotificacoesAberto] = React.useState(false);
  const [pontoConfirmando, setPontoConfirmando] = React.useState(null);
  const [registrandoPonto, setRegistrandoPonto] = React.useState(false);
  const [rolouTopo, setRolouTopo] = React.useState(false);

  // Controle do popup de saídas não registradas
  const [modalSemSaidaAberto, setModalSemSaidaAberto] = React.useState(false);
  const [modalJustificativaAberto, setModalJustificativaAberto] = React.useState(false);
  const [justificativaPreenchida, setJustificativaPreenchida] = React.useState(null);
  const [popupAutoDisparado, setPopupAutoDisparado] = React.useState(false);
  const [avisoModalManual, setAvisoModalManual] = React.useState(null);
  const [dispensadoAvisoId, setDispensadoAvisoId] = React.useState(null);

  // Notificação urgente ou comunicado administrativo direto para abrir em modal
  const notificacaoModalAuto = React.useMemo(() => {
    return (notificacoes || []).find(
      (n) => !n.lida && n.id !== dispensadoAvisoId && (n.abrirComoModal === true || n.tipo === "comunicado_admin")
    );
  }, [notificacoes, dispensadoAvisoId]);

  const notificacaoModalAtiva = avisoModalManual || notificacaoModalAuto;

  // Verifica se o colaborador está em período de FÉRIAS hoje (pelo botão na aba Funcionários ou pelo calendário de ausências)
  const feriasAtiva = React.useMemo(() => {
    const listaAusencias = config?.ausencias || empresaConfig?.config?.ausencias || [];
    const hojeKey = format(new Date(), "yyyy-MM-dd");
    const encontrada = listaAusencias.find(
      (aus) =>
        aus?.tipo === "FERIAS" &&
        (!aus.userId || aus.userId === usuario?.uid) &&
        aus.dataInicio &&
        aus.dataFim &&
        hojeKey >= aus.dataInicio &&
        hojeKey <= aus.dataFim
    );

    if (encontrada) {
      const inicioObj = new Date(`${encontrada.dataInicio}T12:00:00`);
      const fimObj = new Date(`${encontrada.dataFim}T12:00:00`);
      const diasRestantes = Math.max(1, differenceInCalendarDays(fimObj, startOfToday()) + 1);

      return {
        ...encontrada,
        inicioFormatado: format(inicioObj, "dd/MM/yyyy", { locale: ptBR }),
        fimFormatado: format(fimObj, "dd/MM/yyyy", { locale: ptBR }),
        diasRestantes,
      };
    }

    if (perfil?.emFerias === true) {
      return {
        tipo: "FERIAS",
        manual: true,
        inicioFormatado: null,
        fimFormatado: null,
        diasRestantes: null,
      };
    }

    return null;
  }, [config?.ausencias, empresaConfig?.config?.ausencias, usuario?.uid, perfil?.emFerias]);

  // Verifica se o colaborador possui um ACORDO de horário especial ativo hoje
  const acordoAtivoHoje = React.useMemo(() => {
    const listaAusencias = config?.ausencias || empresaConfig?.config?.ausencias || [];
    const hojeKey = format(new Date(), "yyyy-MM-dd");
    return (
      listaAusencias.find(
        (aus) =>
          aus?.tipo === "ACORDO" &&
          (!aus.userId || aus.userId === usuario?.uid) &&
          aus.dataInicio &&
          aus.dataFim &&
          hojeKey >= aus.dataInicio &&
          hojeKey <= aus.dataFim &&
          aus.horaEntrada &&
          aus.horaSaida
      ) || null
    );
  }, [config?.ausencias, empresaConfig?.config?.ausencias, usuario?.uid]);

  // Identifica dias anteriores em que o colaborador bateu a entrada mas não registrou saída
  const diasSemSaida = React.useMemo(() => {
    if (!dias || dias.length === 0) return [];
    const hojeKey = format(new Date(), "yyyy-MM-dd");
    return dias.filter((d) => {
      if (d.dataKey >= hojeKey) return false;
      const temEntrada = !!d.ponto_indices?.entrada;
      const temSaida = !!d.ponto_indices?.saida;
      const isAbonado = d.status === "Abonado" || d.status === "Férias" || d.status === "Recesso";
      return temEntrada && !temSaida && !isAbonado;
    }).sort((a, b) => b.dataKey.localeCompare(a.dataKey));
  }, [dias]);

  // Dispara o popup automaticamente ao abrir caso haja pendências (1x por sessão)
  React.useEffect(() => {
    if (carregandoSaldo || diasSemSaida.length === 0 || popupAutoDisparado) return;
    const vistoSessao = sessionStorage.getItem("popup_sem_saida_visto");
    if (!vistoSessao) {
      setModalSemSaidaAberto(true);
      setPopupAutoDisparado(true);
    }
  }, [carregandoSaldo, diasSemSaida.length, popupAutoDisparado]);

  const handleFecharModalSemSaida = () => {
    setModalSemSaidaAberto(false);
    sessionStorage.setItem("popup_sem_saida_visto", "true");
  };

  const handleJustificarDiaSemSaida = (dia) => {
    const mapDias = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
    const diaData = dia.data || new Date(`${dia.dataKey}T12:00:00`);
    const diaSemana = mapDias[diaData.getDay()];
    const { jornadas: jDoDia, carga: cDoDia } = resolverJornadaDoDia(
      perfil?.jornadas || perfil?.jornada,
      perfil?.cargaHorariaSemanal || 44,
      perfil?.historicoJornadas,
      dia.dataKey
    );
    const jFinal = isNovaJornada40hVigente(config?.regras?.novaJornada40h, dia.dataKey, cDoDia)
      ? reduzirJornadaPara40h(jDoDia).jornadas
      : jDoDia;
    const jornadaDia = jFinal?.[diaSemana] || jFinal;
    const horaSaida = jornadaDia?.saida || "17:00";

    setJustificativaPreenchida({
      tipo: "SAIDA",
      dataHoraSolicitada: `${dia.dataKey}T${horaSaida}`,
      justificativa: `Esqueci de registrar a saída do dia ${format(diaData, "dd/MM/yyyy", { locale: ptBR })}.`,
      motivo: "ESQUECI_PONTO"
    });
    setModalJustificativaAberto(true);
  };

  React.useEffect(() => {
    if (!usuario?.uid) return undefined;

    const verificar = () => {
      if (navigator.onLine) verificarAtrasosFn().catch(() => { });
    };
    verificar();
    const intervalo = window.setInterval(verificar, 5 * 60 * 1000);
    return () => window.clearInterval(intervalo);
  }, [usuario?.uid]);

  // ✅ Verifica se é final de semana
  const ehFimDeSemana = React.useMemo(() => isWeekend(new Date()), []);

  // ✅ Verifica pontos batidos HOJE (incluindo fila offline)
  const tiposFeitosHoje = React.useMemo(() => {
    const hoje = new Date();
    const fila = obterFila().filter(p => p.userId === usuario?.uid);

    // Mescla histórico do Firestore + Fila Offline
    const todos = [...fila, ...historico];

    // Filtra apenas os de hoje e mapeia os tipos
    const feitos = todos
      .filter(p => {
        const d = getDataPonto(p);
        return d && isSameDay(d, hoje);
      })
      .map(p => p.type);

    return new Set(feitos);
  }, [historico, pendentes, usuario?.uid]);

  // ✅ Padrão fixo de Entrada e Saída
  const tiposAtivos = React.useMemo(() => [TIPOS.ENTRADA, TIPOS.SAIDA], []);

  const todosConcluidos = React.useMemo(() => {
    return tiposFeitosHoje.has(TIPOS.ENTRADA) && tiposFeitosHoje.has(TIPOS.SAIDA);
  }, [tiposFeitosHoje]);

  // ✅ Filtra pontos de hoje para a lista de histórico
  const pontosHoje = React.useMemo(() => {
    const hoje = new Date();
    return historico.filter(p => {
      const d = getDataPonto(p);
      return d && isSameDay(d, hoje);
    });
  }, [historico, pendentes, usuario?.uid]);

  // ✅ Identifica batidas de hoje para exibição suave de Entrada e Saída
  const pontoEntradaHoje = React.useMemo(() => {
    return pontosHoje.find(p => p.type === TIPOS.ENTRADA);
  }, [pontosHoje]);

  const pontoSaidaHoje = React.useMemo(() => {
    return pontosHoje.find(p => p.type === TIPOS.SAIDA);
  }, [pontosHoje]);

  // ✅ Verifica se a entrada já foi registrada hoje
  const temEntradaHoje = React.useMemo(() => {
    return tiposFeitosHoje.has(TIPOS.ENTRADA);
  }, [tiposFeitosHoje]);

  // ✅ Próxima ação inteligente (Entrada -> Saída)
  const proximoTipo = React.useMemo(() => {
    if (!temEntradaHoje) {
      return TIPOS.ENTRADA;
    }
    if (tipoSelecionado && !tiposFeitosHoje.has(tipoSelecionado)) {
      return tipoSelecionado;
    }
    if (!tiposFeitosHoje.has(TIPOS.SAIDA)) {
      return TIPOS.SAIDA;
    }
    return null;
  }, [tipoSelecionado, tiposFeitosHoje, temEntradaHoje]);

  // ✅ Cálculo da meta diária esperada de trabalho (em minutos)
  const metaMinutosHoje = React.useMemo(() => {
    if (acordoAtivoHoje?.horaEntrada && acordoAtivoHoje?.horaSaida) {
      const iniA = horaParaMin(acordoAtivoHoje.horaEntrada);
      const fimA = horaParaMin(acordoAtivoHoje.horaSaida);
      if (iniA !== null && fimA !== null && fimA > iniA) {
        return fimA - iniA;
      }
    }

    const mapDias = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
    const refData = agora || new Date();
    const diaSemanaIdx = refData.getDay();
    const diaSemana = mapDias[diaSemanaIdx];
    const hojeKey = format(refData, "yyyy-MM-dd");

    const { jornadas: jornadasVigentes, carga: cargaSemanal } = resolverJornadaDoDia(
      perfil?.jornadas || perfil?.jornada,
      perfil?.cargaHorariaSemanal || empresaConfig?.config?.regras?.cargaHorariaSemanal || 44,
      perfil?.historicoJornadas,
      hojeKey
    );

    const jornadaDia = jornadasVigentes?.[diaSemana] || jornadasVigentes;
    let esperadoBase = null;
    if (jornadaDia?.ativo !== false && jornadaDia?.entrada && jornadaDia?.saida) {
      const ini = horaParaMin(jornadaDia.entrada);
      const fim = horaParaMin(jornadaDia.saida);
      if (ini !== null && fim !== null && fim > ini) {
        esperadoBase = fim - ini;
      }
    }

    if (
      jornadaDia?.ativo !== false &&
      diaSemanaIdx >= 1 &&
      diaSemanaIdx <= 5 &&
      isNovaJornada40hVigente(config?.regras?.novaJornada40h, hojeKey, cargaSemanal, esperadoBase)
    ) {
      return 540; // Nova Jornada 40h: 9 horas diárias (segunda a sexta)
    }

    if (esperadoBase !== null) {
      return esperadoBase;
    }

    if (cargaSemanal >= 44) return 540; // 9 horas (540min)
    if (cargaSemanal >= 40) return 480; // 8 horas (480min)
    if (cargaSemanal >= 30) return 360; // 6 horas (360min)
    return 540;
  }, [acordoAtivoHoje, perfil, empresaConfig, config?.regras?.novaJornada40h, agora]);

  // ✅ Monitor em tempo real: tempo trabalhado, quanto falta para o expediente e horas extras
  const statusExpediente = React.useMemo(() => {
    if (!temEntradaHoje || !pontoEntradaHoje) {
      return {
        iniciado: false,
        finalizado: false,
        segundosTrabalhados: 0,
        segundosRestantes: metaMinutosHoje * 60,
        segundosExtras: 0,
        progressoPct: 0,
        ehHoraExtra: false,
        previsaoSaida: null,
      };
    }

    const dEntrada = getDataPonto(pontoEntradaHoje);
    if (!dEntrada) {
      return {
        iniciado: false,
        finalizado: false,
        segundosTrabalhados: 0,
        segundosRestantes: metaMinutosHoje * 60,
        segundosExtras: 0,
        progressoPct: 0,
        ehHoraExtra: false,
        previsaoSaida: null,
      };
    }

    const dSaida = pontoSaidaHoje ? getDataPonto(pontoSaidaHoje) : null;
    const refAgora = agora || new Date();
    const finalizado = !!dSaida;

    let segundosTrabalhados = 0;
    if (finalizado) {
      segundosTrabalhados = Math.max(0, Math.floor((dSaida.getTime() - dEntrada.getTime()) / 1000));
    } else {
      segundosTrabalhados = Math.max(0, Math.floor((refAgora.getTime() - dEntrada.getTime()) / 1000));
    }

    const metaSegundos = metaMinutosHoje * 60;
    const ehHoraExtra = segundosTrabalhados >= metaSegundos;
    const segundosRestantes = ehHoraExtra ? 0 : Math.max(0, metaSegundos - segundosTrabalhados);
    const segundosExtras = ehHoraExtra ? segundosTrabalhados - metaSegundos : 0;
    const progressoPct = Math.min(100, Math.max(0, (segundosTrabalhados / metaSegundos) * 100));

    let previsaoSaida = null;
    try {
      const timestampFim = dEntrada.getTime() + (metaMinutosHoje * 60 * 1000);
      previsaoSaida = format(new Date(timestampFim), "HH:mm");
    } catch (e) {
      // ignore
    }

    return {
      iniciado: true,
      finalizado,
      segundosTrabalhados,
      segundosRestantes,
      segundosExtras,
      progressoPct,
      ehHoraExtra,
      previsaoSaida,
    };
  }, [temEntradaHoje, pontoEntradaHoje, pontoSaidaHoje, metaMinutosHoje, agora]);

  const statusTexto = React.useMemo(() => {
    const exigirGeoEmpresa = empresaConfig?.config?.regras?.exigirGeo !== false;
    const exigirGeoUser = perfil?.exigirGeo !== false;
    const exigirGeo = exigirGeoEmpresa && exigirGeoUser;

    if (!exigirGeo) return "Geofencing Desativado (Livre para registrar de qualquer local)";
    if (!checou) return "Validando localização...";
    if (validacao.ok) return `Localização Validada: ${empresaConfig?.nome || "Sede"}`;
    if (validacao.ok === false)
      return `Fora do raio permitido (${validacao.distance}m)`;
    return "Localização não verificada";
  }, [checou, validacao, empresaConfig, perfil]);

  // ✅ validar local ao entrar na tela (e quando voltar pro app)
  React.useEffect(() => {
    const checkPermission = async () => {
      if (!navigator.permissions) return;
      try {
        const status = await navigator.permissions.query({ name: "geolocation" });
        setPermissaoGPS(status.state);

        if (status.state === "prompt") {
          setShowConsentModal(true);
        }

        status.onchange = () => setPermissaoGPS(status.state);
      } catch (e) {
        console.error("Erro ao checar permissão GPS:", e);
      }
    };

    const run = async () => {
      try {
        await validarLocal();
      } catch (e) {
        // Se der erro de permissão (code 1), a gente já captura via navigator.permissions
        // mas alguns browsers não suportam navigator.permissions.query({...})
        if (e.message?.includes("negada")) {
          setPermissaoGPS("denied");
        }
      } finally {
        setChecou(true);
      }
    };

    checkPermission();
    run();

    const onVis = () => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [validarLocal]);

  const bloqueado = React.useMemo(() => {
    // colaborador bloqueia fora do raio ou fim de semana; admin não bloqueia
    if (isAdmin) return false;

    // Regra personalizada: se a empresa ou o usuário individual não exige geolocalização, não bloqueia
    const exigirGeoEmpresa = empresaConfig?.config?.regras?.exigirGeo !== false;
    const exigirGeoUser = perfil?.exigirGeo !== false;
    const exigirGeo = exigirGeoEmpresa && exigirGeoUser;

    const foraDoRaio = checou && validacao.ok === false;

    return (exigirGeo && foraDoRaio) || ehFimDeSemana;
  }, [isAdmin, checou, validacao.ok, ehFimDeSemana, empresaConfig, perfil]);

  const handle = async (tipo) => {
    if (!temEntradaHoje && tipo !== TIPOS.ENTRADA) {
      toast.error("Você precisa primeiro registrar a Entrada antes de bater a Saída!");
      return;
    }
    if (permissaoGPS === "denied") {
      toast.error("Localização bloqueada. Ative nas configurações do navegador.");
      return;
    }
    if (ehFimDeSemana && !isAdmin) {
      toast.error("Registro de ponto não disponível no final de semana.");
      return;
    }
    if (tiposFeitosHoje.has(tipo)) {
      toast.error("Este ponto já foi registrado hoje!");
      return;
    }
    try {
      await registrarPonto(tipo);
    } catch (err) {
      console.error(err);
      toast.error("Erro ao registrar ponto. Tente novamente.");
    }
  };

  const handleConfirmar = (tipoManual = null) => {
    const alvo = (typeof tipoManual === "string" ? tipoManual : null) || proximoTipo;
    if (!alvo) {
      toast.error("Você já concluiu todos os registros de hoje!");
      return;
    }
    if (!temEntradaHoje && alvo !== TIPOS.ENTRADA) {
      toast.error("Você precisa primeiro registrar a Entrada antes de bater a Saída!");
      return;
    }
    if (bloqueado && !isAdmin) {
      toast.error("Você está fora do raio permitido.");
      return;
    }

    setPontoConfirmando(alvo);
  };

  const handleEfetivarPonto = async () => {
    const alvo = pontoConfirmando;
    if (!alvo) return;
    setPontoConfirmando(null);

    if (temModulo('face')) {
      setTipoSelecionado(alvo);
      setModalFaceAberto(true);
    } else {
      setRegistrandoPonto(true);
      try {
        await handle(alvo);
      } finally {
        setRegistrandoPonto(false);
      }
    }
  };

  const handleSucessoFace = async () => {
    setModalFaceAberto(false);
    try {
      const alvo = tipoSelecionado || proximoTipo;
      if (alvo) await handle(alvo);
    } catch (err) {
      console.error(err);
      toast.error("Erro ao registrar ponto após autenticação facial.");
    }
    setTipoSelecionado(null);
  };


  const handleAceitarConsentimento = () => {
    setShowConsentModal(false);
    validarLocal().catch(e => {
      if (e.message?.includes("negada")) {
        setPermissaoGPS("denied");
      }
    });
  };

  if (carregandoHist || (carregandoGeo && !checou)) return <LoadingGlobal />;

  if (!perfil) {
    return (
      <Tela>
        <Conteudo>
          <FiAlertTriangle size={48} color="#f1c40f" style={{ marginBottom: '20px' }} />
          <h2 style={{ color: '#fff' }}>Perfil não encontrado</h2>
          <p style={{ color: '#8d8d99', textAlign: 'center', margin: '16px 0' }}>
            Não encontramos seus dados de acesso no sistema.
            Entre em contato com o administrador da sua empresa.
          </p>
          <BotaoReativar onClick={logout}>Sair do Sistema</BotaoReativar>
        </Conteudo>
      </Tela>
    );
  }

  return (
    <Tela
      onScroll={(e) => {
        const scrolled = e.currentTarget.scrollTop > 6;
        if (scrolled !== rolouTopo) setRolouTopo(scrolled);
      }}
    >
      <Topo $rolou={rolouTopo} style={{ "--cor-primaria": corPrimaria }}>
        <Marca>
          <Logo src={logoUrl} alt={empresaConfig?.config?.nomePainel || empresaConfig?.nome || "PontoFlow"} />
          <span>{empresaConfig?.config?.nomePainel || empresaConfig?.nome || "PontoFlow"}</span>
        </Marca>

        <AcoesTopo>
          {pendentes > 0 && (
            <BadgePendentes $ativo={true}>
              Pendentes: <strong>{pendentes}</strong>
            </BadgePendentes>
          )}

          {online && pendentes > 0 && (
            <BotaoTopo onClick={syncAgora} disabled={sincronizando} title="Sincronizar agora">
              {sincronizando ? "Sync..." : "Sync"}
            </BotaoTopo>
          )}

          <NotificationBadge
            count={naoLidasCount}
            onClick={() => setModalNotificacoesAberto(true)}
          />

          <BotaoTema compacto={true} />

          <BotaoTopo onClick={() => setModalTrocaSenhaAberto(true)} title="Trocar Senha" aria-label="Trocar senha">
            <GoPasskeyFill size={18} aria-hidden="true" />
          </BotaoTopo>

          <BotaoTopo onClick={logout} title="Sair" aria-label="Sair da conta">
            <FiLogOut size={18} aria-hidden="true" />
          </BotaoTopo>
        </AcoesTopo>
      </Topo>

      <Conteudo>
        <BadgesWrapper>
          <SeloSeguranca>
            <FiShield size={14} />
            <span>Geofence Ativo</span>
          </SeloSeguranca>

          {empresaConfig?.config?.regras?.cargaHorariaSemanal && (
            <BadgeMeta>
              <FiClock size={14} />
              <span>Carga: {empresaConfig?.config?.regras?.cargaHorariaSemanal}h</span>
            </BadgeMeta>
          )}

          {acordoAtivoHoje && (
            <BadgeMeta style={{ background: "rgba(139, 92, 246, 0.14)", borderColor: "rgba(139, 92, 246, 0.35)", color: "#8b5cf6" }}>
              <FiCalendar size={14} aria-hidden="true" />
              <span>Acordo: {acordoAtivoHoje.horaEntrada} às {acordoAtivoHoje.horaSaida}</span>
            </BadgeMeta>
          )}
        </BadgesWrapper>

        <SaudacaoFuncionario>
          Olá, <strong>{perfil?.nome?.split(' ')[0] || "Colaborador"}</strong>!
        </SaudacaoFuncionario>

        <Relogio>{hora}</Relogio>
        <Data>{data}</Data>

        {temModulo('bancoHoras') && (
          <ContainerSaldo>
            <HeaderSaldo>
              <LabelSaldo>Meu Banco de Horas</LabelSaldo>
              <BotaoSyncSaldo onClick={() => window.location.reload(true)}>
                <FiRefreshCw size={12} /> Sincronizar
              </BotaoSyncSaldo>
            </HeaderSaldo>
            <GradeSaldo>
              <BoxSaldo $positivo={saldoMinutos >= 0}>
                <ValorSaldo $positivo={saldoMinutos >= 0}>{formatarSaldo(saldoMinutos)}</ValorSaldo>
                <SubSaldo>Saldo em Horas</SubSaldo>
              </BoxSaldo>
              <BoxSaldo $positivo={saldoMinutos >= 0}>
                <ValorSaldo $positivo={saldoMinutos >= 0}>{saldoMinutos >= 0 ? "+" : ""}{saldoDias.toFixed(1)}d</ValorSaldo>
                <SubSaldo>Saldo em Dias</SubSaldo>
              </BoxSaldo>
            </GradeSaldo>
            {permitirFolgaCompensatoria && (
              <BotaoSolicitarHoraExtra
                type="button"
                disabled={saldoMinutos <= 0}
                title={
                  saldoMinutos <= 0
                    ? "Você precisa ter saldo positivo de horas extras para solicitar folga compensatória"
                    : `Solicitar folga compensatória (limite: ${formatarSaldo(saldoMinutos)})`
                }
                onClick={() => {
                  if (saldoMinutos <= 0) {
                    toast.error("Você precisa ter saldo positivo de horas extras para solicitar folga compensatória.");
                    return;
                  }
                  setJustificativaPreenchida({
                    tipo: "FOLGA_COMPENSATORIA",
                    motivo: "FOLGA_COMPENSATORIA",
                    dataHoraSolicitada: format(new Date(), "yyyy-MM-dd'T'12:00"),
                    justificativa: ""
                  });
                  setModalJustificativaAberto(true);
                }}
              >
                <FiPlusCircle size={15} aria-hidden="true" />
                <span>
                  {saldoMinutos > 0
                    ? `Solicitar Folga Compensatória (${formatarSaldo(saldoMinutos)})`
                    : "Folga Compensatória (sem saldo disponível)"}
                </span>
              </BotaoSolicitarHoraExtra>
            )}
          </ContainerSaldo>
        )}

        {diasSemSaida.length > 0 && (
          <BannerSemSaida onClick={() => setModalSemSaidaAberto(true)}>
            <BannerSemSaidaIcone>
              <FiAlertTriangle size={18} />
            </BannerSemSaidaIcone>
            <BannerSemSaidaInfo>
              <strong>Atenção:</strong> Você possui {diasSemSaida.length} saída(s) pendente(s) de dias anteriores.
            </BannerSemSaidaInfo>
            <BannerSemSaidaBotao>Ver dias</BannerSemSaidaBotao>
          </BannerSemSaida>
        )}

        {feriasAtiva ? (
          <CardFerias>
            <FeriasBrilho />
            <FeriasTopoBadge>
              <FiSun size={14} />
              <span>Modo Férias Ativo</span>
            </FeriasTopoBadge>

            <FeriasIconeSol>
              <FiSun size={36} />
            </FeriasIconeSol>

            <FeriasTitulo>
              Boas Férias, {perfil?.nome?.split(" ")[0] || "Colaborador"}!
            </FeriasTitulo>

            <FeriasMensagem>
              Aproveite muito seus dias de descanso para recarregar as energias!
              Seu registro de ponto está dispensado durante todo este período.
              Desejamos excelentes férias e nos vemos na volta!
            </FeriasMensagem>

            {feriasAtiva.motivo && (
              <FeriasObservacao>{feriasAtiva.motivo}</FeriasObservacao>
            )}

            <FeriasInfoGrid>
              {feriasAtiva.inicioFormatado && feriasAtiva.fimFormatado ? (
                <>
                  <FeriasInfoItem>
                    <span className="label">
                      <FiCalendar size={12} aria-hidden="true" /> Período de Férias
                    </span>
                    <strong>
                      {feriasAtiva.inicioFormatado} até {feriasAtiva.fimFormatado}
                    </strong>
                  </FeriasInfoItem>

                  <FeriasInfoItem>
                    <span className="label">
                      <FiSun size={12} aria-hidden="true" /> Descanso
                    </span>
                    <strong>
                      {feriasAtiva.diasRestantes === 1
                        ? "Último dia de férias!"
                        : `${feriasAtiva.diasRestantes} dias restantes`}
                    </strong>
                  </FeriasInfoItem>
                </>
              ) : (
                <FeriasInfoItem>
                  <span className="label">
                    <FiCheckCircle size={12} aria-hidden="true" /> Status do Ponto
                  </span>
                  <strong>Férias em andamento — Ponto dispensado</strong>
                </FeriasInfoItem>
              )}
            </FeriasInfoGrid>
          </CardFerias>
        ) : (
          <>
        <Status role="status" aria-live="polite">
          <PontoStatus $ok={validacao.ok === true} $bad={validacao.ok === false} />
          <span>{carregandoGeo ? "Obtendo GPS..." : statusTexto}</span>
        </Status>

        <PainelEntradaSaida>
          <CardBatida
            $feito={tiposFeitosHoje.has(TIPOS.ENTRADA)}
            $selecionado={tipoSelecionado === TIPOS.ENTRADA || (!tipoSelecionado && proximoTipo === TIPOS.ENTRADA)}
            onClick={() => {
              if (!tiposFeitosHoje.has(TIPOS.ENTRADA)) {
                setTipoSelecionado(TIPOS.ENTRADA);
              }
            }}
          >
            <CardBatidaTopo>
              <span className="titulo">Entrada</span>
              {tiposFeitosHoje.has(TIPOS.ENTRADA) ? (
                <BadgeFeito>✓ Concluído</BadgeFeito>
              ) : (
                <BadgePendente $destaque={proximoTipo === TIPOS.ENTRADA}>
                  {proximoTipo === TIPOS.ENTRADA ? "Próxima batida" : "Pendente"}
                </BadgePendente>
              )}
            </CardBatidaTopo>
            <CardBatidaHora>
              {pontoEntradaHoje
                ? new Date(getDataPonto(pontoEntradaHoje)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
                : "--:--"}
            </CardBatidaHora>
            <CardBatidaSub>
              {tiposFeitosHoje.has(TIPOS.ENTRADA) ? "Registrado com sucesso" : "Início do expediente"}
            </CardBatidaSub>
          </CardBatida>

          <CardBatida
            $feito={tiposFeitosHoje.has(TIPOS.SAIDA)}
            $desativado={!temEntradaHoje && !tiposFeitosHoje.has(TIPOS.SAIDA)}
            $selecionado={tipoSelecionado === TIPOS.SAIDA || (!tipoSelecionado && proximoTipo === TIPOS.SAIDA)}
            onClick={() => {
              if (!temEntradaHoje) {
                toast.error("Você precisa primeiro registrar a Entrada antes de bater a Saída!");
                return;
              }
              if (!tiposFeitosHoje.has(TIPOS.SAIDA)) {
                setTipoSelecionado(TIPOS.SAIDA);
              }
            }}
          >
            <CardBatidaTopo>
              <span className="titulo">Saída</span>
              {tiposFeitosHoje.has(TIPOS.SAIDA) ? (
                <BadgeFeito>✓ Concluído</BadgeFeito>
              ) : !temEntradaHoje ? (
                <BadgeBloqueado>🔒 Indisponível</BadgeBloqueado>
              ) : (
                <BadgePendente $destaque={proximoTipo === TIPOS.SAIDA}>
                  {proximoTipo === TIPOS.SAIDA ? "Próxima batida" : "Pendente"}
                </BadgePendente>
              )}
            </CardBatidaTopo>
            <CardBatidaHora>
              {pontoSaidaHoje
                ? new Date(getDataPonto(pontoSaidaHoje)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
                : "--:--"}
            </CardBatidaHora>
            <CardBatidaSub>
              {tiposFeitosHoje.has(TIPOS.SAIDA)
                ? "Registrado com sucesso"
                : !temEntradaHoje
                  ? "Aguardando registro de entrada"
                  : "Término do expediente"}
            </CardBatidaSub>
          </CardBatida>
        </PainelEntradaSaida>

        {/* ⏱️ Monitor de Expediente & Horas Extras (Discreto & Compacto) */}
        <CardMonitorExpediente
          $tipo={
            !statusExpediente.iniciado
              ? "aguardando"
              : statusExpediente.finalizado
                ? "finalizado"
                : statusExpediente.ehHoraExtra
                  ? "verde"
                  : "vermelho"
          }
        >
          {!statusExpediente.iniciado ? (
            <MonitorLinhaPrincipal>
              <MonitorTag $tipo="aguardando">
                <FiClock size={12} />
                <span>Jornada: {formatarTempoHm(metaMinutosHoje * 60)}</span>
              </MonitorTag>
              <MonitorInfoSecundaria>Aguardando entrada</MonitorInfoSecundaria>
            </MonitorLinhaPrincipal>
          ) : statusExpediente.finalizado ? (
            <MonitorLinhaPrincipal>
              <MonitorTag $tipo={statusExpediente.ehHoraExtra ? "verde" : "neutro"}>
                <FiCheckCircle size={12} />
                <span>Expediente Finalizado</span>
              </MonitorTag>
              <MonitorTempoDestaque $cor={statusExpediente.ehHoraExtra ? "#22c55e" : "#cbd5e1"}>
                {formatarTempoHm(statusExpediente.segundosTrabalhados)}
                {statusExpediente.ehHoraExtra && ` (+${formatarTempoHm(statusExpediente.segundosExtras)} extra)`}
              </MonitorTempoDestaque>
            </MonitorLinhaPrincipal>
          ) : statusExpediente.ehHoraExtra ? (
            <>
              <MonitorLinhaPrincipal>
                <MonitorTag $tipo="verde">
                  <span className="dot pulse" />
                  <span>Horas extras:</span>
                  <strong>+{formatarTempoHms(statusExpediente.segundosExtras)}</strong>
                </MonitorTag>
                <MonitorTempoDestaque $cor="#22c55e">
                  Total: {formatarTempoHms(statusExpediente.segundosTrabalhados)}
                </MonitorTempoDestaque>
              </MonitorLinhaPrincipal>

              <BarraProgressoTrilho>
                <BarraProgressoPreenchimento
                  $cor="linear-gradient(90deg, #22c55e, #4ade80)"
                  $largura="100%"
                />
              </BarraProgressoTrilho>

              <MonitorLinhaSub>
                <span>Meta de {formatarTempoHm(metaMinutosHoje * 60)} atingida</span>
                <span>Bata a saída ao finalizar</span>
              </MonitorLinhaSub>
            </>
          ) : (
            <>
              <MonitorLinhaPrincipal>
                <MonitorTag $tipo="vermelho">
                  <span className="dot" />
                  <span>Faltam:</span>
                  <strong>{formatarTempoHms(statusExpediente.segundosRestantes)}</strong>
                </MonitorTag>
                <MonitorTempoDestaque $cor="#ef4444">
                  Decorrido: {formatarTempoHms(statusExpediente.segundosTrabalhados)}
                </MonitorTempoDestaque>
              </MonitorLinhaPrincipal>

              <BarraProgressoTrilho>
                <BarraProgressoPreenchimento
                  $cor="linear-gradient(90deg, #ef4444, #f87171)"
                  $largura={`${statusExpediente.progressoPct}%`}
                />
              </BarraProgressoTrilho>

              <MonitorLinhaSub>
                <span>Meta: {formatarTempoHm(metaMinutosHoje * 60)}</span>
                {statusExpediente.previsaoSaida && (
                  <span>Saída prevista: <strong>{statusExpediente.previsaoSaida}</strong></span>
                )}
              </MonitorLinhaSub>
            </>
          )}
        </CardMonitorExpediente>

        <BotaoFace
          onClick={() => handleConfirmar()}
          disabled={!proximoTipo || bloqueado || carregandoGeo || todosConcluidos}
          style={{ background: todosConcluidos ? "rgba(255,255,255,0.08)" : `linear-gradient(135deg, ${corPrimaria}, ${corPrimaria}dd)` }}
        >
          {temModulo('face') ? <FiCamera /> : <FiClock />}
          {todosConcluidos
            ? "Jornada Concluída por Hoje"
            : temModulo('face')
              ? `Confirmar ${proximoTipo === TIPOS.ENTRADA ? "Entrada" : proximoTipo === TIPOS.SAIDA ? "Saída" : "Ponto"} Facial`
              : `Bater ${proximoTipo === TIPOS.ENTRADA ? "Entrada" : proximoTipo === TIPOS.SAIDA ? "Saída" : "Ponto"} Agora`}
        </BotaoFace>

        {ehFimDeSemana && (
          <MensagemAlerta>
            🗓️ Estamos no final de semana. O registro de ponto não está disponível.
            {isAdmin && <span style={{ display: 'block', fontSize: '11px', opacity: 0.7, marginTop: '4px' }}>(Acesso liberado para Administrador)</span>}
          </MensagemAlerta>
        )}

        {todosConcluidos ? (
          <MensagemConcluido>
            🎉 Você já completou todos os seus registros de hoje!
          </MensagemConcluido>
        ) : bloqueado && !ehFimDeSemana && (
          <Aviso>
            Você está fora do raio permitido. Aproxime-se do local de trabalho para
            liberar os botões.
          </Aviso>
        )}

        {/* Histórico Recente (Início) */}
        <SecaoHistorico>
          <TituloSecao>
            <FiClock size={16} /> Registros de Hoje
          </TituloSecao>
          <ListaHistorico>
            {pontosHoje.map((p) => (
              <ItemHistorico key={p.id}>
                <ItemInfo>
                  <TipoPonto>{p.type === 'ENTRADA' ? 'Entrada' : p.type === 'SAIDA' ? 'Saída' : p.type}</TipoPonto>
                  <DataHora>{new Date(getDataPonto(p)).toLocaleString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</DataHora>
                </ItemInfo>
                <ItemAcoes>
                  <Indicator $ok={p.dentroDoRaio}>
                    {p.dentroDoRaio ? <FiMapPin size={12} /> : <FiAlertTriangle size={12} />}
                  </Indicator>
                  <BtnMapa onClick={() => setPontoParaMapa(p)} aria-label="Ver localização do registro no mapa" title="Ver localização no mapa">
                    <FiMap size={14} aria-hidden="true" />
                  </BtnMapa>
                </ItemAcoes>
              </ItemHistorico>
            ))}
            {pontosHoje.length === 0 && <SemHistorico>Nenhum registro hoje.</SemHistorico>}
          </ListaHistorico>
        </SecaoHistorico>
        {/* Histórico Recente (Fim) */}
          </>
        )}
      </Conteudo>

      <TabbarMobile mostrarAdmin={isAdmin} />

      <ModalTrocaSenha
        aberto={perfil?.primeiroAcesso === true || modalTrocaSenhaAberto}
        obrigatorio={perfil?.primeiroAcesso === true}
        onSucesso={() => {
          recarregarPerfil();
          setModalTrocaSenhaAberto(false);
        }}
        onFechar={() => setModalTrocaSenhaAberto(false)}
      />

      <ModalMapaPonto
        aberto={!!pontoParaMapa}
        ponto={pontoParaMapa}
        onFechar={() => setPontoParaMapa(null)}
      />

      <ModalConsentimentoGPS
        aberto={showConsentModal}
        onAceitar={handleAceitarConsentimento}
      />

      <ModalNovaAtualizacao corPrimaria={corPrimaria} />

      <ModalConfirmarPonto
        aberto={!!pontoConfirmando}
        onFechar={() => setPontoConfirmando(null)}
        onConfirmar={handleEfetivarPonto}
        tipo={pontoConfirmando}
        hora={hora}
        data={data}
        corPrimaria={corPrimaria}
        carregando={registrandoPonto}
      />

      {modalFaceAberto && (
        <FacePontoModal
          tipo={tipoSelecionado}
          onSucesso={handleSucessoFace}
          onCancelar={() => setModalFaceAberto(false)}
        />
      )}

      <ModalNotificacoes
        aberto={modalNotificacoesAberto}
        onFechar={() => setModalNotificacoesAberto(false)}
        notificacoes={notificacoes}
        onMarcarLida={marcarComoLida}
        onMarcarTodasLidas={marcarTodasComoLidas}
        onExcluir={excluirNotificacao}
        onAbrirNotificacao={(item) => setAvisoModalManual(item)}
      />

      <ModalAvisoColaborador
        notificacao={notificacaoModalAtiva}
        onConfirmarLeitura={(id) => {
          marcarComoLida(id);
          setAvisoModalManual(null);
        }}
        onFechar={() => {
          if (notificacaoModalAtiva?.id) {
            setDispensadoAvisoId(notificacaoModalAtiva.id);
          }
          setAvisoModalManual(null);
        }}
      />

      <ModalPontosSemSaida
        aberto={modalSemSaidaAberto}
        onFechar={handleFecharModalSemSaida}
        diasSemSaida={diasSemSaida}
        justificativas={justificativas}
        onJustificar={handleJustificarDiaSemSaida}
      />

      <ModalJustificativa
        aberto={modalJustificativaAberto}
        onFechar={() => {
          setModalJustificativaAberto(false);
          setJustificativaPreenchida(null);
        }}
        editandoObj={justificativaPreenchida}
      />

      {permissaoGPS === "denied" && (
        <OverlayBloqueio>
          <CardBloqueio>
            <FiAlertTriangle size={48} color="#f1c40f" />
            <TituloBloqueio>Acesso à Localização Negado</TituloBloqueio>
            <DescBloqueio>
              O PontoFlow precisa da sua localização para validar o registro de ponto.
              Você bloqueou o acesso anteriormente.
            </DescBloqueio>

            <Passos>
              <strong>Como reativar:</strong>
              <p>1. Clique no ícone de 🔒 ou ⚙️ na barra de endereço do navegador.</p>
              <p>2. Ative a opção "Localização".</p>
              <p>3. Recarregue esta página.</p>
            </Passos>

            <BotaoReativar onClick={() => window.location.reload()}>
              Já ativei, recarregar
            </BotaoReativar>
          </CardBloqueio>
        </OverlayBloqueio>
      )}
    </Tela>
  );
}

/* ---------------- styled ---------------- */

const Tela = styled.div`
  height: 100vh;
  height: 100dvh;
  overflow-y: auto;
  overflow-x: hidden;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-y: contain;
  background: ${({ theme }) => theme.cores.fundo};
  color: ${({ theme }) => theme.cores.texto};
`;

const Topo = styled.header`
  position: sticky;
  top: 0;
  z-index: 100;
  min-height: 56px;
  padding: 0 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: ${({ theme, $rolou }) => ($rolou ? theme.cores.tabbarFundo : "transparent")};
  backdrop-filter: ${({ $rolou }) => ($rolou ? "blur(16px) saturate(180%)" : "none")};
  -webkit-backdrop-filter: ${({ $rolou }) => ($rolou ? "blur(16px) saturate(180%)" : "none")};
  border-bottom: 1px solid ${({ theme, $rolou }) => ($rolou ? theme.cores.borda : "transparent")};
  transition: background 0.2s ease, border-color 0.2s ease;

  @media (max-width: 768px) {
    padding-top: 8px;
    padding-bottom: ${({ $rolou }) => ($rolou ? "8px" : "0px")};
    min-height: 64px;
  }
`;

const Marca = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 900;
`;

const Logo = styled.img`
  width: 28px;
  height: 28px;
  border-radius: 8px;
  object-fit: contain;
`;

const AcoesTopo = styled.div`
  display: flex;
  gap: 10px;
`;

const BotaoTopo = styled.button`
  border: 1px solid ${({ theme }) => theme.cores.borda};
  background: ${({ theme }) => theme.cores.superficie2};
  color: ${({ theme }) => theme.cores.texto2};
  height: 40px;
  padding: 0 12px;
  border-radius: 12px;
  font-weight: 800;
  font-size: 12px;
  cursor: pointer;

`;

const BadgePendentes = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  background: ${({ theme }) => theme.cores.alerta + "33"};
  color: ${({ theme }) => theme.cores.alerta};
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11px;
  border: 1px solid ${({ theme }) => theme.cores.alerta + "66"};
  cursor: pointer;

  strong {
    font-weight: 800;
  }
`;

const Conteudo = styled.main`
  padding: 22px 16px 90px;
  display: flex;
  flex-direction: column;
  align-items: center;
`;

const BadgesWrapper = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
`;

const SeloSeguranca = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 999px;
  background: ${({ theme }) => theme.cores.superficie2};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  color: ${({ theme }) => theme.cores.texto2};
  font-size: 12px;

  svg {
    color: #2ecc71;
  }
`;

const BadgeMeta = styled(SeloSeguranca)`
  background: ${({ theme }) => theme.cores.azul}15;
  border-color: ${({ theme }) => theme.cores.azul}33;
  color: ${({ theme }) => theme.cores.azul};

  svg {
    color: ${({ theme }) => theme.cores.azul};
  }
`;

const SaudacaoFuncionario = styled.p`
  margin: 16px 0 0;
  font-size: 18px;
  color: ${({ theme }) => theme.cores.texto2};
  text-align: center;
  font-weight: 500;

  strong {
    color: ${({ theme }) => theme.cores.texto};
    font-weight: 700;
  }
`;

const ContainerSaldo = styled.div`
  width: 100%;
  max-width: 420px;
  margin-top: 24px;
`;

const HeaderSaldo = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
`;

const LabelSaldo = styled.div`
  font-size: 11px;
  font-weight: 800;
  color: ${({ theme }) => theme.cores.texto2};
  text-transform: uppercase;
  letter-spacing: 0.8px;
`;

const BotaoSyncSaldo = styled.button`
  display: flex;
  align-items: center;
  gap: 6px;
  background: transparent;
  border: 1px solid ${({ theme }) => theme.cores.borda};
  color: ${({ theme }) => theme.cores.texto2};
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    color: ${({ theme }) => theme.cores.azul};
    border-color: ${({ theme }) => theme.cores.azul};
    background: ${({ theme }) => theme.cores.azul}15;
  }
`;

const GradeSaldo = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
`;

const BotaoSolicitarHoraExtra = styled.button`
  margin-top: 10px;
  width: 100%;
  height: 40px;
  border-radius: 12px;
  border: 1px solid ${({ theme }) => theme.cores.azul}44;
  background: ${({ theme }) => theme.cores.azul}14;
  color: ${({ theme }) => theme.cores.azul};
  font-size: 12.5px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover:not(:disabled) {
    background: ${({ theme }) => theme.cores.azul};
    color: #fff;
    border-color: ${({ theme }) => theme.cores.azul};
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
    border-color: ${({ theme }) => theme.cores.borda};
    background: ${({ theme }) => theme.cores.superficie2};
    color: ${({ theme }) => theme.cores.texto2};
  }
`;

const BoxSaldo = styled.div`
  background: ${({ theme }) => theme.cores.superficie2};
  border: 1px solid ${({ theme, $positivo }) =>
    $positivo ? "rgba(46, 204, 113, 0.2)" : "rgba(231, 76, 60, 0.2)"};
  padding: 14px;
  border-radius: 16px;
  text-align: center;
  box-shadow: 0 4px 12px rgba(0,0,0,0.1);
`;

const ValorSaldo = styled.div`
  font-size: 18px;
  font-weight: 900;
  color: ${({ theme, $positivo }) => $positivo ? "#2ecc71" : "#e74c3c"};
  margin-bottom: 2px;
  letter-spacing: -0.5px;
`;

const SubSaldo = styled.div`
  font-size: 10px;
  color: ${({ theme }) => theme.cores.texto2};
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.3px;
`;

const BannerSemSaida = styled.div`
  width: 100%;
  max-width: 420px;
  margin-top: 14px;
  background: rgba(243, 156, 18, 0.1);
  border: 1px solid rgba(243, 156, 18, 0.3);
  border-radius: 14px;
  padding: 12px 14px;
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
  transition: all 0.2s ease;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);

  &:hover {
    background: rgba(243, 156, 18, 0.16);
    border-color: rgba(243, 156, 18, 0.45);
    transform: translateY(-1px);
  }
`;

const BannerSemSaidaIcone = styled.div`
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: rgba(243, 156, 18, 0.2);
  color: #f39c12;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
`;

const BannerSemSaidaInfo = styled.div`
  flex: 1;
  font-size: 12px;
  color: #e2e8f0;
  line-height: 1.4;

  strong {
    color: #f39c12;
  }
`;

const BannerSemSaidaBotao = styled.span`
  font-size: 10px;
  font-weight: 800;
  color: #f39c12;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  padding: 5px 9px;
  border-radius: 8px;
  background: rgba(243, 156, 18, 0.15);
  border: 1px solid rgba(243, 156, 18, 0.25);
  white-space: nowrap;
`;

const Relogio = styled.div`
  margin-top: 14px;
  font-size: 56px;
  font-weight: 300;
  letter-spacing: 1px;
`;

const Data = styled.div`
  margin-top: 8px;
  font-size: 12px;
  letter-spacing: 1.6px;
  color: ${({ theme }) => theme.cores.texto2};
  text-transform: uppercase;
`;

const Status = styled.div`
  margin-top: 18px;
  display: flex;
  gap: 10px;
  align-items: center;
  color: ${({ theme }) => theme.cores.texto2};
  font-size: 13px;
`;

const PontoStatus = styled.span`
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: ${({ theme, $ok, $bad }) =>
    $ok ? theme.cores.sucesso : $bad ? theme.cores.perigo : theme.cores.alerta};
  box-shadow: 0 0 0 4px rgba(255, 255, 255, 0.05);
`;

const Grid = styled.div`
  width: 100%;
  max-width: 420px;
  margin-top: 26px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
`;

const PainelEntradaSaida = styled.div`
  width: 100%;
  max-width: 420px;
  margin-top: 24px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
`;

const CardBatida = styled.div`
  background: ${({ theme, $feito, $selecionado, $desativado }) =>
    $desativado
      ? (theme.nome === "dark" ? "rgba(255, 255, 255, 0.01)" : "rgba(0, 0, 0, 0.02)")
      : $feito
        ? (theme.nome === "dark" ? "rgba(46, 204, 113, 0.08)" : "rgba(22, 163, 74, 0.08)")
        : $selecionado
          ? (theme.nome === "dark" ? "rgba(79, 172, 254, 0.12)" : "rgba(47, 129, 247, 0.08)")
          : theme.cores.superficie};
  border: 2px solid ${({ theme, $feito, $selecionado, $desativado }) =>
    $desativado
      ? (theme.nome === "dark" ? "rgba(255, 255, 255, 0.04)" : "rgba(0, 0, 0, 0.06)")
      : $feito
        ? "rgba(46, 204, 113, 0.4)"
        : $selecionado
          ? "var(--cor-primaria, #4facfe)"
          : theme.cores.borda};
  border-radius: 18px;
  padding: 16px 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  opacity: ${({ $desativado }) => ($desativado ? 0.45 : 1)};
  cursor: ${({ $feito, $desativado }) => ($desativado ? "not-allowed" : $feito ? "default" : "pointer")};
  transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  box-shadow: ${({ theme }) => theme.sombra.suave};

  &:hover {
    ${({ $feito, $desativado }) =>
    !$feito &&
    !$desativado &&
    `
      transform: translateY(-2px);
      border-color: var(--cor-primaria, #4facfe);
      background: rgba(79, 172, 254, 0.08);
    `}
  }

  &:active {
    ${({ $feito, $desativado }) => !$feito && !$desativado && `transform: scale(0.98);`}
  }
`;

const CardBatidaTopo = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;

  .titulo {
    font-size: 13px;
    font-weight: 800;
    color: ${({ theme }) => theme.cores.texto};
    letter-spacing: 0.3px;
  }
`;

const BadgeFeito = styled.span`
  background: rgba(46, 204, 113, 0.15);
  color: #2ecc71;
  border: 1px solid rgba(46, 204, 113, 0.3);
  font-size: 10px;
  font-weight: 800;
  padding: 3px 8px;
  border-radius: 999px;
`;

const BadgeBloqueado = styled.span`
  background: ${({ theme }) => theme.nome === "dark" ? "rgba(255, 255, 255, 0.05)" : "rgba(0, 0, 0, 0.04)"};
  color: ${({ theme }) => theme.cores.texto2};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  font-size: 10px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 999px;
  opacity: 0.8;
`;

const BadgePendente = styled.span`
  background: ${({ $destaque, theme }) =>
    $destaque ? "rgba(79, 172, 254, 0.15)" : theme.nome === "dark" ? "rgba(255, 255, 255, 0.05)" : "rgba(0, 0, 0, 0.04)"};
  color: ${({ $destaque, theme }) => ($destaque ? "var(--cor-primaria, #4facfe)" : theme.cores.texto2)};
  border: 1px solid
    ${({ $destaque, theme }) =>
    $destaque ? "rgba(79, 172, 254, 0.3)" : theme.cores.borda};
  font-size: 10px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 999px;
  animation: ${({ $destaque }) => ($destaque ? "pulse 2s infinite" : "none")};

  @keyframes pulse {
    0% { opacity: 0.8; }
    50% { opacity: 1; }
    100% { opacity: 0.8; }
  }
`;

const CardBatidaHora = styled.div`
  font-size: 28px;
  font-weight: 900;
  color: ${({ theme }) => theme.cores.texto};
  letter-spacing: 0.5px;
  margin: 4px 0 2px;
  font-variant-numeric: tabular-nums;
`;

const CardBatidaSub = styled.div`
  font-size: 11px;
  color: ${({ theme }) => theme.cores.texto2};
  font-weight: 500;
`;

const ChipsGrid = styled.div`
  width: 100%;
  max-width: 420px;
  margin-top: 26px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
`;

const Chip = styled.button`
  height: 72px;
  border-radius: 14px;
  border: 2px solid ${({ theme, $selecionado, $feito, $desativado }) =>
    $desativado ? "rgba(255, 255, 255, 0.04)" :
      $feito ? theme.cores.sucesso + "66" :
        $selecionado ? theme.cores.azul :
          theme.cores.borda};
  background: ${({ theme, $selecionado, $feito, $desativado }) =>
    $desativado ? "rgba(255, 255, 255, 0.01)" :
      $feito ? theme.cores.sucesso + "15" :
        $selecionado ? theme.cores.azul + "20" :
          theme.cores.superficie2};
  color: ${({ theme, $selecionado, $feito, $desativado }) =>
    $desativado ? "#8d8d99" :
      $feito ? theme.cores.sucesso :
        $selecionado ? theme.cores.azul :
          theme.cores.texto2};
  font-weight: 700;
  font-size: 13px;
  opacity: ${({ $desativado }) => ($desativado ? 0.45 : 1)};
  cursor: ${({ $feito, $desativado }) => ($desativado ? "not-allowed" : $feito ? "default" : "pointer")};
  transition: all 0.15s ease;
  letter-spacing: 0.2px;

  &:hover:not(:disabled) {
    border-color: ${({ theme, $feito, $desativado }) => !$feito && !$desativado && theme.cores.azul};
    background: ${({ theme, $feito, $desativado }) => !$feito && !$desativado && theme.cores.azul + "15"};
  }

  &:active:not(:disabled) {
    ${({ $desativado }) => !$desativado && `transform: scale(0.97);`}
  }
`;

const CardMonitorExpediente = styled.div`
  width: 100%;
  max-width: 420px;
  margin-top: 12px;
  border-radius: 14px;
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: all 0.25s ease;

  ${({ $tipo, theme }) => {
    switch ($tipo) {
      case "vermelho":
        return `
          background: rgba(239, 68, 68, 0.08);
          border: 1px solid rgba(239, 68, 68, 0.25);
        `;
      case "verde":
        return `
          background: rgba(34, 197, 94, 0.08);
          border: 1px solid rgba(34, 197, 94, 0.3);
        `;
      case "finalizado":
        return `
          background: ${theme.cores.superficie2};
          border: 1px solid ${theme.cores.borda};
        `;
      default:
        return `
          background: ${theme.cores.superficie2};
          border: 1px solid ${theme.cores.borda};
        `;
    }
  }}
`;

const MonitorLinhaPrincipal = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

const MonitorTag = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;

  strong {
    font-size: 12px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
  }

  ${({ $tipo, theme }) => {
    if ($tipo === "vermelho") {
      return `
        color: #ef4444;
        .dot { background: #ef4444; }
      `;
    }
    if ($tipo === "verde") {
      return `
        color: #22c55e;
        .dot {
          background: #22c55e;
          animation: pulseDot 1.5s infinite;
        }
      `;
    }
    return `
      color: ${theme.cores.texto2};
      .dot { background: ${theme.cores.texto2}; }
    `;
  }}

  @keyframes pulseDot {
    0% { transform: scale(0.9); opacity: 0.7; }
    50% { transform: scale(1.2); opacity: 1; }
    100% { transform: scale(0.9); opacity: 0.7; }
  }
`;

const MonitorTempoDestaque = styled.div`
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: ${({ $cor, theme }) => $cor || theme.cores.texto2};
`;

const MonitorInfoSecundaria = styled.div`
  font-size: 11px;
  color: ${({ theme }) => theme.cores.texto2};
  font-weight: 500;
`;

const BarraProgressoTrilho = styled.div`
  width: 100%;
  height: 3px;
  background: ${({ theme }) => theme.cores.borda};
  border-radius: 999px;
  overflow: hidden;
`;

const BarraProgressoPreenchimento = styled.div`
  height: 100%;
  width: ${({ $largura }) => $largura || "0%"};
  background: ${({ $cor }) => $cor || "#4facfe"};
  border-radius: 999px;
  transition: width 0.3s ease;
`;

const MonitorLinhaSub = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10px;
  color: ${({ theme }) => theme.cores.texto2};

  strong {
    color: ${({ theme }) => theme.cores.texto};
    font-weight: 600;
  }
`;

const BotaoFace = styled.button`
  width: 100%;
  max-width: 420px;
  margin-top: 16px;
  height: 58px;
  border: 0;
  border-radius: 16px;
  background: linear-gradient(135deg, #4facfe, #00f2fe);
  color: #111;
  font-weight: 800;
  font-size: 15px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  cursor: pointer;
  transition: all 0.2s ease;
  letter-spacing: 0.3px;

  &:hover:not(:disabled) {
    filter: brightness(1.08);
    transform: translateY(-1px);
  }

  &:active:not(:disabled) {
    transform: scale(0.98);
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
`;

const Botao = styled.button`
  height: 92px;
  border: 0;
  border-radius: ${({ theme }) => theme.raio.xl};
  background: ${({ theme, $cor }) => theme.cores[$cor]};
  color: rgba(0, 0, 0, 0.72);
  font-weight: 900;
  font-size: 13px;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  box-shadow: ${({ theme }) => theme.sombra.suave};
  transition: transform 0.08s ease, opacity 0.12s ease;
    cursor: pointer;


  &:active {
    transform: scale(0.98);
  }

  &:disabled {
    opacity: 0.45;
    transform: none;
  }
`;

const Aviso = styled.div`
  margin-top: 14px;
  max-width: 420px;
  width: 100%;
  padding: 12px 14px;
  border-radius: ${({ theme }) => theme.raio.lg};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  background: ${({ theme }) => theme.cores.superficie2};
  color: ${({ theme }) => theme.cores.texto2};
  font-size: 13px;
`;

const MensagemConcluido = styled.div`
  margin-top: 24px;
  padding: 16px;
  background: ${({ theme }) => theme.cores.sucesso + "15"};
  border: 1px solid ${({ theme }) => theme.cores.sucesso + "40"};
  border-radius: 12px;
  color: ${({ theme }) => theme.cores.sucesso};
  font-weight: 700;
  font-size: 14px;
  text-align: center;
  max-width: 420px;
  width: 100%;
  animation: fadeIn 0.4s ease-out;

  @keyframes fadeIn {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }
`;

const MensagemAlerta = styled.div`
  margin-top: 24px;
  padding: 16px;
  background: ${({ theme }) => theme.cores.alerta + "15"};
  border: 1px solid ${({ theme }) => theme.cores.alerta + "40"};
  border-radius: 12px;
  color: ${({ theme }) => theme.cores.alerta};
  font-weight: 700;
  font-size: 14px;
  text-align: center;
  max-width: 420px;
  width: 100%;
  animation: fadeIn 0.4s ease-out;
`;

const SecaoHistorico = styled.section`
  width: 100%;
  max-width: 420px;
  margin-top: 32px;
`;

const TituloSecao = styled.h3`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 800;
  color: ${({ theme }) => theme.cores.texto2};
  margin-bottom: 12px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
`;

const ListaHistorico = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

const ItemHistorico = styled.div`
  background: ${({ theme }) => theme.cores.superficie2};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 12px;
  padding: 12px 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

const ItemInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const TipoPonto = styled.span`
  font-size: 14px;
  font-weight: 700;
  color: ${({ theme }) => theme.cores.texto};
`;

const DataHora = styled.span`
  font-size: 12px;
  color: ${({ theme }) => theme.cores.texto2};
`;

const ItemAcoes = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

const Indicator = styled.div`
  width: 24px;
  height: 24px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: ${({ theme, $ok }) => $ok ? theme.cores.sucesso + '15' : theme.cores.perigo + '15'};
  color: ${({ theme, $ok }) => $ok ? theme.cores.sucesso : theme.cores.perigo};
`;

const BtnMapa = styled.button`
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid ${({ theme }) => theme.cores.borda};
  background: ${({ theme }) => theme.cores.superficie};
  color: ${({ theme }) => theme.cores.texto2};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s;

  &:hover:not(:disabled) {
    background: ${({ theme }) => theme.cores.azul};
    color: #fff;
    border-color: ${({ theme }) => theme.cores.azul};
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
    border-color: ${({ theme }) => theme.cores.borda};
    background: ${({ theme }) => theme.cores.superficie2};
    color: ${({ theme }) => theme.cores.texto2};
  }
`;

const SemHistorico = styled.div`
  text-align: center;
  font-size: 13px;
  color: ${({ theme }) => theme.cores.texto2};
  padding: 20px;
  background: ${({ theme }) => theme.cores.superficie2};
  border-radius: 12px;
  border: 1px dashed ${({ theme }) => theme.cores.borda};
`;

const OverlayBloqueio = styled.div`
  position: fixed;
  inset: 0;
  background: rgba(18, 18, 20, 0.98);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  z-index: 10000;
  backdrop-filter: blur(10px);
`;

const CardBloqueio = styled.div`
  background: #19191b;
  border: 1px solid rgba(255, 255, 255, 0.1);
  padding: 32px;
  border-radius: 24px;
  max-width: 400px;
  width: 100%;
  text-align: center;
`;

const TituloBloqueio = styled.h2`
  font-size: 20px;
  font-weight: 800;
  margin: 20px 0 12px;
  color: #fff;
`;

const DescBloqueio = styled.p`
  font-size: 14px;
  color: ${({ theme }) => theme.cores.texto2};
  line-height: 1.6;
  margin-bottom: 24px;
`;

const Passos = styled.div`
  text-align: left;
  background: rgba(255, 255, 255, 0.03);
  padding: 16px;
  border-radius: 12px;
  margin-bottom: 24px;

  strong {
    display: block;
    font-size: 13px;
    color: #fff;
    margin-bottom: 12px;
  }

  p {
    font-size: 12px;
    color: ${({ theme }) => theme.cores.texto2};
    margin: 8px 0;
    line-height: 1.4;
  }
`;

const BotaoReativar = styled.button`
  width: 100%;
  height: 48px;
  background: ${({ theme }) => theme.cores.azul};
  color: #fff;
  border: 0;
  border-radius: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    filter: brightness(1.1);
  }
`;

/* ── Card Especial de Boas Férias ── */

const CardFerias = styled.div`
  position: relative;
  width: 100%;
  max-width: 420px;
  margin-top: 22px;
  padding: 28px 22px 24px;
  border-radius: 24px;
  background: linear-gradient(145deg, #0284c7 0%, #0ea5e9 42%, #f59e0b 125%);
  color: #ffffff;
  text-align: center;
  overflow: hidden;
  box-shadow: 0 18px 40px rgba(14, 165, 233, 0.28);
  border: 1px solid rgba(255, 255, 255, 0.25);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
`;

const FeriasBrilho = styled.div`
  position: absolute;
  top: -60px;
  right: -60px;
  width: 180px;
  height: 180px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(254, 240, 138, 0.55) 0%, rgba(254, 240, 138, 0) 70%);
  pointer-events: none;
`;

const FeriasTopoBadge = styled.div`
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.2);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.3);
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.7px;
  color: #fff;
`;

const FeriasIconeSol = styled.div`
  position: relative;
  z-index: 1;
  width: 72px;
  height: 72px;
  margin-top: 4px;
  border-radius: 22px;
  background: rgba(255, 255, 255, 0.22);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fef08a;
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.14);

  svg {
    animation: girarSol 18s linear infinite;
  }

  @keyframes girarSol {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
`;

const FeriasTitulo = styled.h2`
  position: relative;
  z-index: 1;
  margin: 4px 0 0;
  font-size: 24px;
  font-weight: 900;
  letter-spacing: -0.4px;
  color: #ffffff;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.14);
`;

const FeriasMensagem = styled.p`
  position: relative;
  z-index: 1;
  margin: 0;
  font-size: 14px;
  line-height: 1.55;
  color: rgba(255, 255, 255, 0.94);
  max-width: 340px;
`;

const FeriasObservacao = styled.div`
  position: relative;
  z-index: 1;
  font-size: 12px;
  font-weight: 600;
  padding: 6px 12px;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.14);
  color: #fff;
`;

const FeriasInfoGrid = styled.div`
  position: relative;
  z-index: 1;
  width: 100%;
  margin-top: 6px;
  display: grid;
  grid-template-columns: 1fr;
  gap: 8px;
`;

const FeriasInfoItem = styled.div`
  padding: 11px 14px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.25);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;

  .label {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: rgba(255, 255, 255, 0.88);
  }

  strong {
    font-size: 14px;
    font-weight: 800;
    color: #ffffff;
  }
`;

