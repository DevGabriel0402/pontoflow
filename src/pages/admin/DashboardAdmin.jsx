import React from "react";
import styled from "styled-components";
import { useAdminPontos } from "../../hooks/useAdminPontos";
import { exportarPontosPdf } from "../../utils/exportarPontosPdf";
import { exportarResumoPdf } from "../../utils/exportarResumoPdf";
import { exportarMensalPdf } from "../../utils/exportarMensalPdf";
import { exportarParaCsv } from "../../utils/exportarCsv";
import { useNavigate } from "react-router-dom";
import ModalMapaPonto from "../../components/ModalMapaPonto";
import {
  FiFileText, FiFile, FiSearch, FiGrid, FiClock, FiSettings, FiDownload, FiMapPin, FiAlertTriangle, FiAlertCircle, FiCheckSquare, FiMoreVertical, FiUserPlus, FiUsers, FiUserCheck, FiUserX, FiArrowLeft, FiMap, FiCalendar, FiCheckCircle, FiTrash2, FiMessageSquare, FiEdit2, FiDatabase, FiLock, FiLogOut, FiKey,
  FiShield, FiBell, FiPlus, FiUpload, FiShare2, FiChevronDown, FiSun
} from "react-icons/fi";
import { format, differenceInMinutes, startOfMonth, endOfMonth, addDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import SeletorAcordeao from "../../components/SeletorAcordeao";
import ModalEditarFuncionario from "../../components/admin/ModalEditarFuncionario";
import MapaConfig from "../../components/admin/MapaConfig";
import ModalConfirmacao from "../../components/ModalConfirmacao";
import { db } from "../../services/firebase";
import { doc, setDoc, getDoc, updateDoc, collection, addDoc, serverTimestamp, query, where, onSnapshot } from "firebase/firestore";
import { toast } from "react-hot-toast";
import { useAdminFuncionarios } from "../../hooks/useAdminFuncionarios";
import TabbarAdminMobile from "../../components/admin/TabbarAdminMobile";
import { useConfig } from "../../contexts/ConfigContexto";
import LoadingGlobal from "../../components/LoadingGlobal";
import { deletarFuncionarioFn, corrigirCompanyFn, resetarSenhaPadraoFn } from "../../services/funcoes";
import { useAuth } from "../../contexts/AuthContexto";
import BannerNovaAtualizacao from "../../components/admin/BannerNovaAtualizacao";
import PainelJustificativas from "../../components/admin/PainelJustificativas";
import PainelBancoHoras from "../../components/admin/PainelBancoHoras";
import PainelFaltasNaoJustificadas from "../../components/admin/PainelFaltasNaoJustificadas";
import PainelCadastro from "../../components/admin/PainelCadastro";
import ModalTrocaSenha from "../../components/colaborador/ModalTrocaSenha";
import ModalCompartilharSistema from "../../components/admin/ModalCompartilharSistema";
import ModalEnviarNotificacao from "../../components/admin/ModalEnviarNotificacao";
import BotaoTema from "../../components/BotaoTema";
import { usePonto } from "../../hooks/usePonto";
import { calcularResumoDiario, formatarDuracao, reduzirJornadaPara40h, parseCargaHoraria } from "../../utils/pontoUtils";
import { MOTIVOS_JUSTIFICATIVA } from "../../components/colaborador/ModalJustificativa";
import { maskMatricula } from "../../utils/mascaras";
import DateRangePicker from "../../components/DateRangePicker";
import { INITIAL_MANUAL_DATA, gerarManualHtml } from "../../utils/manualTemplate";
import { baixarBackup, restaurarBackup } from "../../services/backup";

const TIPOS = [
  { value: "TODOS", label: "Todos" },
  { value: "ENTRADA", label: "Entrada" },
  { value: "SAIDA", label: "Saída" },
];

const getMotivoLabel = (motivoValue) => {
  const m = MOTIVOS_JUSTIFICATIVA.find(opt => opt.value === motivoValue);
  return m ? m.label : "Justificado";
};

function formatarTipo(tipo) {
  const map = {
    ENTRADA: "Entrada",
    SAIDA: "Saída",
  };
  return map[tipo] || tipo;
}

function getDataPonto(p) {
  if (p?.dataHoraOriginal) return new Date(p.dataHoraOriginal);
  if (p?.criadoEmLocal) return new Date(p.criadoEmLocal);
  if (p?.criadoEm?.toDate) return p.criadoEm.toDate();
  if (p?.criadoEm) return new Date(p.criadoEm);
  return null;
}

function formatarData(p) {
  const d = getDataPonto(p);
  if (!d) return "—";
  try {
    if (isNaN(d.getTime())) return "Data Inválida";
    return format(d, "dd/MM/yyyy HH:mm", { locale: ptBR });
  } catch (e) {
    return "Erro Data";
  }
}

export default function DashboardAdmin() {
  const navigate = useNavigate();
  const { usuario, perfil, logout, temModulo, empresaConfig } = useAuth();
  const corPrimaria = empresaConfig?.config?.visual?.corPrimaria || "var(--cor-primaria, #2f81f7)";
  const logoUrl = empresaConfig?.config?.visual?.logoUrl || "/icons/pwa-512x512.png";
  const isSuperAdmin = perfil?.isSuperAdmin === true;
  const { itens, carregando, erro } = useAdminPontos();
  const { config, nomePainel } = useConfig();
  const temPonto = (id) => {
    // Se não houver config ou pontosAtivos, mostra tudo (fallback legacy)
    const ativos = config?.regras?.pontosAtivos || configPontosAtivos || ['entrada', 'saida'];
    return ativos.includes(id);

  };
  const { validacao, validarLocal } = usePonto();

  const [buscaNome, setBuscaNome] = React.useState("");
  const [tipo, setTipo] = React.useState("TODOS");
  const [mesVisaoGeral, setMesVisaoGeral] = React.useState(() => format(new Date(), "yyyy-MM"));
  const [dataInicio, setDataInicio] = React.useState(() => format(startOfMonth(new Date()), "yyyy-MM-dd"));
  const [dataFim, setDataFim] = React.useState(() => format(endOfMonth(new Date()), "yyyy-MM-dd"));

  const opcoesMesesVisaoGeral = React.useMemo(() => {
    const mesesNomes = [
      "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
      "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
    ];
    const hoje = new Date();
    const lista = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
      lista.push({
        value: format(d, "yyyy-MM"),
        label: `${mesesNomes[d.getMonth()]} / ${d.getFullYear()}`
      });
    }
    if (mesVisaoGeral === "PERSONALIZADO") {
      lista.unshift({ value: "PERSONALIZADO", label: "Período Personalizado" });
    }
    return lista;
  }, [mesVisaoGeral]);

  const handleSelecionarMesVisaoGeral = (mesVal) => {
    setMesVisaoGeral(mesVal);
    if (mesVal === "PERSONALIZADO") return;
    const [anoStr, mesStr] = mesVal.split("-");
    const dataBase = new Date(Number(anoStr), Number(mesStr) - 1, 1);
    setDataInicio(format(startOfMonth(dataBase), "yyyy-MM-dd"));
    setDataFim(format(endOfMonth(dataBase), "yyyy-MM-dd"));
  };
  const [mostrarToast, setMostrarToast] = React.useState(false);
  const [abaAtiva, setAbaAtiva] = React.useState("DASHBOARD"); // DASHBOARD, HISTORICO, FUNCIONARIOS, CONFIG
  const [modalSenhaAberto, setModalSenhaAberto] = React.useState(false);
  const [modalCompartilharAberto, setModalCompartilharAberto] = React.useState(false);
  const [subAbaConfig, setSubAbaConfig] = React.useState("regime");
  const [funcEditando, setFuncEditando] = React.useState(null);
  const [notificandoFunc, setNotificandoFunc] = React.useState(null);
  const [modalNotificarTodosAberto, setModalNotificarTodosAberto] = React.useState(false);
  const [confirmarExclusao, setConfirmarExclusao] = React.useState({ aberto: false, func: null });
  const [confirmarResetSenha, setConfirmarResetSenha] = React.useState({ aberto: false, func: null });
  const [resetandoSenha, setResetandoSenha] = React.useState(false);

  // Lista de funcionários para a aba específica
  const { funcionarios, carregando: carregandoFuncs, erro: erroFuncs } = useAdminFuncionarios();
  const [buscaFunc, setBuscaFunc] = React.useState("");

  // Estados para Configurações (Geofencing)
  const [configRaio, setConfigRaio] = React.useState(120);
  const [configLat, setConfigLat] = React.useState(-19.9440459);
  const [configLng, setConfigLng] = React.useState(-43.9147834);
  const [tempNomePainel, setTempNomePainel] = React.useState("");
  const [pontoParaMapa, setPontoParaMapa] = React.useState(null);
  const [configPontosAtivos, setConfigPontosAtivos] = React.useState(['entrada', 'saida']);
  const [configPermitirFolga, setConfigPermitirFolga] = React.useState(true);
  const [salvandoFolgaToggle, setSalvandoFolgaToggle] = React.useState(false);
  const [configNovaJornada40h, setConfigNovaJornada40h] = React.useState({
    ativa: false,
    dataVigencia: null,
    ativadoEm: null,
    ativadoPor: null,
  });
  const [salvandoNovaJornada, setSalvandoNovaJornada] = React.useState(false);
  const [modalAtivarJornadaAberto, setModalAtivarJornadaAberto] = React.useState(false);
  const [dataVigenciaNovaJornada, setDataVigenciaNovaJornada] = React.useState(() =>
    format(addDays(new Date(), 1), "yyyy-MM-dd")
  );
  const [modalDesativarJornadaAberto, setModalDesativarJornadaAberto] = React.useState(false);
  const [codigoDesativarJornada, setCodigoDesativarJornada] = React.useState("");
  const [erroCodigoJornada, setErroCodigoJornada] = React.useState("");
  const [salvandoConfig, setSalvandoConfig] = React.useState(false);
  const [bancoHoras, setBancoHoras] = React.useState([]);
  const backupInputRef = React.useRef(null);
  const [processandoBackup, setProcessandoBackup] = React.useState(false);

  const handleBaixarBackup = async () => {
    setProcessandoBackup(true);
    try {
      await baixarBackup();
      toast.success("Backup baixado com sucesso.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível gerar o backup.");
    } finally {
      setProcessandoBackup(false);
    }
  };

  const handleRestaurarBackup = async (event) => {
    const arquivo = event.target.files?.[0];
    event.target.value = "";
    if (!arquivo) return;
    if (!window.confirm("Restaurar este backup? Os dados serão mesclados e nenhum registro atual será apagado.")) return;

    setProcessandoBackup(true);
    try {
      const backup = JSON.parse(await arquivo.text());
      const resultado = await restaurarBackup(backup);
      toast.success(`${resultado.registrosRestaurados} registros restaurados.`);
    } catch (error) {
      toast.error(error?.message || "Arquivo de backup inválido.");
    } finally {
      setProcessandoBackup(false);
    }
  };

  // Estados para Calendário e Ausências
  const [listaFeriados, setListaFeriados] = React.useState([]);
  const [listaAusencias, setListaAusencias] = React.useState([]);
  const [novaAusencia, setNovaAusencia] = React.useState({
    userId: "",
    dataInicio: format(new Date(), "yyyy-MM-dd"),
    dataFim: format(new Date(), "yyyy-MM-dd"),
    tipo: "FERIADO",
    horaEntrada: "08:00",
    horaSaida: "17:00",
    motivo: ""
  });

  // Validar local ao abrir o painel
  React.useEffect(() => {
    validarLocal();
  }, [validarLocal]);

  // Carregar config inicial do Firestore de forma isolada por empresa
  React.useEffect(() => {
    const carregar = async () => {
      try {
        const companyId = perfil?.companyId;
        const docRef = companyId
          ? doc(db, "companies", companyId)
          : doc(db, "settings", "geofencing");

        const snap = await getDoc(docRef);
        if (snap.exists()) {
          const data = snap.data();
          const configData = data.config || data; // Se for empresa, está em .config; se for global, é o próprio data

          if (configData.raio || configData.raioM) setConfigRaio(configData.raioM || configData.raio);
          if (configData.lat) setConfigLat(configData.lat);
          if (configData.lng) setConfigLng(configData.lng);
          if (configData.nomePainel) {
            setTempNomePainel(configData.nomePainel);
          }
          if (configData.feriados) setListaFeriados(configData.feriados);
          if (configData.ausencias) setListaAusencias(configData.ausencias);
          const pAtivos = configData.regras?.pontosAtivos || configData.pontosAtivos;
          if (Array.isArray(pAtivos) && pAtivos.length > 0) {
            setConfigPontosAtivos(pAtivos);
          }
          setConfigPermitirFolga(configData.regras?.permitirFolgaCompensatoria !== false);
          if (configData.regras?.novaJornada40h) {
            setConfigNovaJornada40h(configData.regras.novaJornada40h);
          }
        }
      } catch (e) {
        console.error("Erro ao carregar settings:", e);
      }
    };
    carregar();
  }, [perfil?.companyId]);

  // Busca lançamentos do banco de horas para cálculo de saldo total
  React.useEffect(() => {
    if (!perfil?.companyId) return;
    const q = query(
      collection(db, "banco_horas"),
      where("companyId", "==", perfil.companyId)
    );
    const unsub = onSnapshot(q, (snap) => {
      setBancoHoras(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  }, [perfil?.companyId]);

  const handleSalvarConfig = async () => {
    setSalvandoConfig(true);
    try {
      const companyId = perfil?.companyId;

      if (companyId) {
        // Salva na empresa específica
        await updateDoc(doc(db, "companies", companyId), {
          "config.raioM": Number(configRaio),
          "config.lat": Number(configLat),
          "config.lng": Number(configLng),
          "config.nomePainel": tempNomePainel.trim() || nomePainel,
          "config.feriados": listaFeriados,
          "config.ausencias": listaAusencias,
          "config.regras.pontosAtivos": configPontosAtivos,
          "config.regras.permitirFolgaCompensatoria": configPermitirFolga,
          "config.atualizadoEm": new Date(),
        });
      } else {
        // Fallback global (legado ou superadmin)
        await setDoc(doc(db, "settings", "geofencing"), {
          raio: Number(configRaio),
          lat: Number(configLat),
          lng: Number(configLng),
          nomePainel: tempNomePainel.trim() || nomePainel,
          feriados: listaFeriados,
          ausencias: listaAusencias,
          "regras.pontosAtivos": configPontosAtivos,
          "regras.permitirFolgaCompensatoria": configPermitirFolga,
          atualizadoEm: new Date(),
        });
      }
      toast.success("Configurações salvas localmente para sua empresa!");
    } catch (e) {
      console.error(e);
      toast.error("Erro ao salvar. Verifique suas permissões.");
    } finally {
      setSalvandoConfig(false);
    }
  };

  const handleToggleFolgaCompensatoria = async () => {
    const novoValor = !configPermitirFolga;
    setConfigPermitirFolga(novoValor);
    setSalvandoFolgaToggle(true);
    try {
      const companyId = perfil?.companyId;
      if (companyId) {
        await updateDoc(doc(db, "companies", companyId), {
          "config.regras.permitirFolgaCompensatoria": novoValor,
          "config.atualizadoEm": new Date(),
        });
      } else {
        await setDoc(doc(db, "settings", "geofencing"), {
          regras: {
            pontosAtivos: configPontosAtivos,
            permitirFolgaCompensatoria: novoValor,
          },
          atualizadoEm: new Date(),
        }, { merge: true });
      }
      toast.success(
        novoValor
          ? "Solicitação de Folga Compensatória ativada para colaboradores."
          : "Solicitação de Folga Compensatória desativada para colaboradores."
      );
    } catch (e) {
      console.error(e);
      setConfigPermitirFolga(!novoValor);
      toast.error("Erro ao atualizar esta configuração.");
    } finally {
      setSalvandoFolgaToggle(false);
    }
  };

  const aplicandoVigenciaRef = React.useRef(false);

  const aplicarNovaJornadaNosColaboradores = React.useCallback(async (vigenciaKey, aplicarNoCadastroAgora) => {
    const listaColabs = (funcionarios || []).filter((f) => f.role !== "admin");
    let totalAtualizados = 0;

    await Promise.all(
      listaColabs.map(async (f) => {
        const jornadaBase = f.jornadas || f.jornada;
        const cargaAtualNum = parseCargaHoraria(f.cargaHorariaSemanal);
        const { alterou, jornadas: jornadasReduzidas } = reduzirJornadaPara40h(jornadaBase);

        if (!alterou && cargaAtualNum < 44) return;

        const historicoAtual = Array.isArray(f.historicoJornadas) ? [...f.historicoJornadas] : [];
        if (historicoAtual.length === 0 && jornadaBase) {
          historicoAtual.push({
            aPartirDe: "2000-01-01",
            jornadas: jornadaBase,
            cargaHorariaSemanal: f.cargaHorariaSemanal || "44 Horas",
          });
        }

        const historicoLimpo = historicoAtual.filter(
          (h) => h && h.origem !== "NOVA_JORNADA_40H" && h.aPartirDe !== vigenciaKey
        );

        historicoLimpo.push({
          aPartirDe: vigenciaKey,
          jornadas: jornadasReduzidas,
          cargaHorariaSemanal: "40 Horas",
          origem: "NOVA_JORNADA_40H",
        });

        historicoLimpo.sort((a, b) => a.aPartirDe.localeCompare(b.aPartirDe));

        const updatePayload = {
          historicoJornadas: historicoLimpo,
        };

        if (aplicarNoCadastroAgora) {
          updatePayload.jornadas = jornadasReduzidas;
          updatePayload.cargaHorariaSemanal = "40 Horas";
        }

        await updateDoc(doc(db, "users", f.id), updatePayload);
        totalAtualizados += 1;
      })
    );

    return totalAtualizados;
  }, [funcionarios]);

  // Quando chegar o dia de vigência da Nova Jornada, aplica automaticamente 07:00–17:00 -> 07:00–16:00 nos cadastros
  React.useEffect(() => {
    const nj = config?.regras?.novaJornada40h || configNovaJornada40h;
    if (!nj?.ativa || !nj?.dataVigencia || nj?.horariosAplicados) return;
    if (!funcionarios || funcionarios.length === 0) return;

    const hojeKey = format(new Date(), "yyyy-MM-dd");
    if (hojeKey < nj.dataVigencia) return;
    if (aplicandoVigenciaRef.current) return;

    aplicandoVigenciaRef.current = true;
    (async () => {
      try {
        const qtd = await aplicarNovaJornadaNosColaboradores(nj.dataVigencia, true);
        const companyId = perfil?.companyId;
        if (companyId) {
          await updateDoc(doc(db, "companies", companyId), {
            "config.regras.novaJornada40h.horariosAplicados": true,
            "config.regras.novaJornada40h.horariosAplicadosEm": new Date().toISOString(),
          });
        }
        setConfigNovaJornada40h((prev) => ({ ...prev, horariosAplicados: true }));
        if (qtd > 0) {
          toast.success(`Nova Jornada 40h entrou em vigor! ${qtd} colaborador(es) atualizados para 07:00–16:00.`);
        }
      } catch (err) {
        console.error("Erro ao aplicar vigência automática da Nova Jornada:", err);
        aplicandoVigenciaRef.current = false;
      }
    })();
  }, [config?.regras?.novaJornada40h, configNovaJornada40h, funcionarios, perfil?.companyId, aplicarNovaJornadaNosColaboradores]);

  const handleAtivarNovaJornada40h = async () => {
    if (!dataVigenciaNovaJornada) {
      toast.error("Informe a data de início da Nova Jornada.");
      return;
    }
    setSalvandoNovaJornada(true);
    try {
      const vigenciaKey = dataVigenciaNovaJornada;
      const hojeKey = format(new Date(), "yyyy-MM-dd");
      const aplicarAgora = hojeKey >= vigenciaKey;
      const vigenciaFmt = format(new Date(`${vigenciaKey}T12:00:00`), "dd/MM/yyyy");

      const totalAtualizados = await aplicarNovaJornadaNosColaboradores(vigenciaKey, aplicarAgora);

      const payload = {
        ativa: true,
        dataVigencia: vigenciaKey,
        ativadoEm: new Date().toISOString(),
        ativadoPor: perfil?.nome || usuario?.email || "Administrador",
        horariosAplicados: aplicarAgora,
      };

      const companyId = perfil?.companyId;
      if (companyId) {
        await updateDoc(doc(db, "companies", companyId), {
          "config.regras.novaJornada40h": payload,
          "config.atualizadoEm": new Date(),
        });
      } else {
        await setDoc(doc(db, "settings", "geofencing"), {
          regras: {
            pontosAtivos: configPontosAtivos,
            permitirFolgaCompensatoria: configPermitirFolga,
            novaJornada40h: payload,
          },
          atualizadoEm: new Date(),
        }, { merge: true });
      }

      setConfigNovaJornada40h(payload);
      setModalAtivarJornadaAberto(false);
      toast.success(
        `Nova Jornada 40h ativada para ${vigenciaFmt}! ${totalAtualizados} colaborador(es) programados (07:00–17:00 → 07:00–16:00) com saldo anterior preservado.`
      );
    } catch (e) {
      console.error(e);
      toast.error("Erro ao ativar a Nova Jornada. Verifique suas permissões.");
    } finally {
      setSalvandoNovaJornada(false);
    }
  };

  const handleConfirmarDesativarNovaJornada40h = async (e) => {
    if (e) e.preventDefault();
    if (!isSuperAdmin) {
      toast.error("Somente o usuário Master pode desativar a Nova Jornada.");
      return;
    }
    if (codigoDesativarJornada.trim() !== "110626") {
      setErroCodigoJornada("Código de segurança incorreto. Tente novamente.");
      return;
    }

    setSalvandoNovaJornada(true);
    setErroCodigoJornada("");
    try {
      // Restaura a jornada anterior dos colaboradores que receberam a transição automática NOVA_JORNADA_40H
      const listaColabs = (funcionarios || []).filter(
        (f) => Array.isArray(f.historicoJornadas) && f.historicoJornadas.some((h) => h?.origem === "NOVA_JORNADA_40H")
      );
      await Promise.all(
        listaColabs.map(async (f) => {
          const restante = f.historicoJornadas
            .filter((h) => h && h.origem !== "NOVA_JORNADA_40H")
            .sort((a, b) => a.aPartirDe.localeCompare(b.aPartirDe));
          const anterior = restante[restante.length - 1];
          const restorePayload = { historicoJornadas: restante };
          if (anterior?.jornadas) restorePayload.jornadas = anterior.jornadas;
          if (anterior?.cargaHorariaSemanal) restorePayload.cargaHorariaSemanal = anterior.cargaHorariaSemanal;
          await updateDoc(doc(db, "users", f.id), restorePayload);
        })
      );

      const payload = {
        ...configNovaJornada40h,
        ativa: false,
        horariosAplicados: false,
        desativadoEm: new Date().toISOString(),
        desativadoPor: perfil?.nome || usuario?.email || "Master",
      };

      const companyId = perfil?.companyId;
      if (companyId) {
        await updateDoc(doc(db, "companies", companyId), {
          "config.regras.novaJornada40h": payload,
          "config.atualizadoEm": new Date(),
        });
      } else {
        await setDoc(doc(db, "settings", "geofencing"), {
          regras: {
            pontosAtivos: configPontosAtivos,
            permitirFolgaCompensatoria: configPermitirFolga,
            novaJornada40h: payload,
          },
          atualizadoEm: new Date(),
        }, { merge: true });
      }

      setConfigNovaJornada40h(payload);
      setModalDesativarJornadaAberto(false);
      setCodigoDesativarJornada("");
      toast.success("Nova Jornada 40h desativada e horários anteriores restaurados.");
    } catch (e) {
      console.error(e);
      toast.error("Erro ao desativar a Nova Jornada.");
    } finally {
      setSalvandoNovaJornada(false);
    }
  };

  React.useEffect(() => {
    if (mostrarToast) {
      const timer = setTimeout(() => {
        setMostrarToast(false);
      }, 3000); // 3 segundos
      return () => clearTimeout(timer);
    }
  }, [mostrarToast]);

  // --- Funções de Exportação ---
  const gerarPdf = () => {
    const periodo =
      dataInicio || dataFim
        ? `${dataInicio || "…"} até ${dataFim || "…"} `
        : "Todos os períodos";

    exportarPontosPdf(filtrados, {
      titulo: `Relatório de Pontos — ${nomePainel}`,
      empresa: nomePainel,
      periodo,
      nomeArquivo: `relatorio_pontos_${format(new Date(), "yyyy-MM-dd_HH-mm")}.pdf`,
    });

    setMostrarToast(true);
  };

  const handleGerarResumoPdf = () => {
    const periodo =
      dataInicio || dataFim
        ? `${dataInicio ? format(new Date(`${dataInicio}T12:00:00`), "dd/MM/yyyy") : "…"} até ${dataFim ? format(new Date(`${dataFim}T12:00:00`), "dd/MM/yyyy") : "…"} `
        : "Todos os períodos";

    exportarResumoPdf(resumoJornada, {
      empresa: nomePainel,
      periodo,
      totalGeral: totalHorasPeriodo,
      pontosAtivos: config?.regras?.pontosAtivos
    });

    setMostrarToast(true);
  };

  const handleGerarMensalPdf = () => {
    const periodo =
      dataInicio || dataFim
        ? `${dataInicio ? format(new Date(`${dataInicio}T12:00:00`), "dd/MM/yyyy") : "…"} até ${dataFim ? format(new Date(`${dataFim}T12:00:00`), "dd/MM/yyyy") : "…"} `
        : "Todos os períodos";

    exportarMensalPdf(resumoJornada, {
      empresa: nomePainel,
      periodo,
      pontosAtivos: config?.regras?.pontosAtivos
    });

    setMostrarToast(true);
  };

  const handleBaixarManual = async () => {
    try {
      const snap = await getDoc(doc(db, "settings", "manual"));
      const conteudo = snap.exists() ? snap.data().template : INITIAL_MANUAL_DATA;
      const htmlFinal = gerarManualHtml(conteudo);

      const win = window.open("", "_blank");
      win.document.write(htmlFinal);
      win.document.close();
    } catch (e) {
      console.error("Erro ao baixar manual:", e);
      const win = window.open("", "_blank");
      win.document.write(gerarManualHtml(INITIAL_MANUAL_DATA));
      win.document.close();
    }
  };

  const handleExportarCsvHistorico = () => {
    const dados = filtrados.map(p => ({
      funcionario: p.userName || "—",
      tipo: formatarTipo(p.type),
      data: formatarData(p),
      origem: p.origem === "offline_queue" ? "Offline" : "Online",
      ip: p.ip || "—",
      status: p.dentroDoRaio ? "Dentro do Raio" : "Fora do Raio",
      distancia: typeof p.distanciaRelativa === "number" ? `${p.distanciaRelativa} m` : "X"
    }));

    exportarParaCsv({
      dados,
      colunas: ["Funcionário", "Tipo", "Data/Hora", "Origem", "IP", "Status Localização", "Distância"],
      chaves: ["funcionario", "tipo", "data", "origem", "ip", "status", "distancia"],
      nomeArquivo: `historico_pontos_${format(new Date(), "yyyy-MM-dd")}.csv`
    });
    toast.success("Histórico exportado em CSV!");
  };

  const handleExportarCsvResumo = () => {
    const colunas = ["Funcionário", "Data"];
    const chaves = ["funcionario", "data"];

    if (temPonto('entrada')) { colunas.push("Entrada"); chaves.push("entrada"); }
    if (temPonto('intervalo_saida')) { colunas.push("Iní. Int"); chaves.push("iniInt"); }
    if (temPonto('intervalo_entrada')) { colunas.push("Fim Int"); chaves.push("fimInt"); }
    if (temPonto('saida')) { colunas.push("Saída"); chaves.push("saida"); }

    colunas.push("Total", "Status");
    chaves.push("total", "status");

    const dados = resumoJornada.map(j => ({
      funcionario: j.userName || "—",
      data: format(j.data, "dd/MM/yyyy"),
      entrada: j.check.entrada ? format(j.check.entrada, "HH:mm") : "—",
      iniInt: j.check.iniInt ? format(j.check.iniInt, "HH:mm") : "—",
      fimInt: j.check.fimInt ? format(j.check.fimInt, "HH:mm") : "—",
      saida: j.check.saida ? format(j.check.saida, "HH:mm") : "—",
      total: j.totalFormatado,
      status: j.status
    }));

    exportarParaCsv({
      dados,
      colunas,
      chaves,
      nomeArquivo: `resumo_jornada_${format(new Date(), "yyyy-MM-dd")}.csv`
    });
    toast.success("Resumo exportado em CSV!");
  };
  // -----------------------------

  const filtrados = React.useMemo(() => {
    const ini = dataInicio ? new Date(`${dataInicio}T00:00:00`) : null;
    const fim = dataFim ? new Date(`${dataFim}T23:59:59`) : null;

    return itens.filter((p) => {
      if (buscaNome && p.userId !== buscaNome) return false;
      if (tipo !== "TODOS" && p.type !== tipo) return false;

      let d;
      if (p.dataHoraOriginal) {
        d = new Date(p.dataHoraOriginal);
      } else {
        d = p.criadoEm?.toDate ? p.criadoEm.toDate() : (p.criadoEm ? new Date(p.criadoEm) : null);
      }

      if (!d) return true;

      if (ini && d < ini) return false;
      if (fim && d > fim) return false;

      return true;
    });
  }, [itens, buscaNome, tipo, dataInicio, dataFim]);

  const countAtivos = React.useMemo(() => {
    const ids = new Set(itens.map(p => p.userId));
    return ids.size;
  }, [itens]);

  const opcoesFuncionarios = React.useMemo(() => {
    const lista = (funcionarios || [])
      .filter(f => f.role !== 'admin')
      .map(f => ({ value: f.id, label: f.nome || f.email || "" }))
      .sort((a, b) => a.label.localeCompare(b.label, "pt-BR", { sensitivity: "base" }));

    return [{ value: "", label: "Todos os Funcionários (A–Z)" }, ...lista];
  }, [funcionarios]);

  const resumoJornada = React.useMemo(() => {
    // 1. Determinar quais funcionários processar
    const funcsInteresse = (funcionarios || []).filter(f => f.role !== 'admin' && f.ativo !== false);

    const funcsProcessar = buscaNome
      ? funcsInteresse.filter(f => f.id === buscaNome)
      : funcsInteresse;

    const todosResumos = [];

    // 2. Calcular para cada um
    funcsProcessar.forEach(func => {
      const pontosUser = itens.filter(p => p.userId === func.id);
      const feriados = config?.feriados || [];

      const dZerado = func.bancoHorasZeradoEm?.toDate
        ? func.bancoHorasZeradoEm.toDate()
        : (func.bancoHorasZeradoEm ? new Date(func.bancoHorasZeradoEm) : null);

      const dataCriacao = dZerado || (func.criadoEm?.toDate ? func.criadoEm.toDate() : (func.criadoEm ? new Date(func.criadoEm) : null));

      // Filtrar apenas lançamentos feitos após a data de zeramento
      const lancamentosValidos = (bancoHoras || []).filter((l) => {
        if (l.userId !== func.id) return false;
        if (!dZerado) return true;
        let dLanc = l.criadoEm?.toDate ? l.criadoEm.toDate() : (l.dataReferencia ? new Date(`${l.dataReferencia}T12:00:00`) : null);
        if (dLanc && dLanc < dZerado) return false;
        return true;
      });

      // Extrair abonos (justificativas aprovadas, folga compensatória ou abonos manuais) para este funcionário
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
        if (aus.userId === func.id || !aus.userId) {
          try {
            let d = new Date(`${aus.dataInicio}T12:00:00`);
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
                abonosFunc[key] = aus.motivo || (aus.tipo === "FERIAS" ? "Férias" : (aus.tipo === "RECESSO" ? "Recesso" : (aus.tipo === "FERIADO" ? "Feriado" : "Abonado")));
              }
              d.setDate(d.getDate() + 1);
            }
          } catch (e) { console.error("Erro ao processar ausência:", e); }
        }
      });

      const dataCriacaoTotal = dataCriacao || new Date();

      // Calcular resumo HISTÓRICO TOTAL (para o Saldo Total)
      const resumoHistorico = calcularResumoDiario(
        pontosUser,
        func.jornadas || func.jornada,
        abonosFunc, // Incluindo abonos aqui
        func.cargaHorariaSemanal,
        format(dataCriacaoTotal, "yyyy-MM-dd"),
        format(new Date(), "yyyy-MM-dd"),
        feriados,
        dataCriacaoTotal,
        acordosFunc,
        config?.regras?.novaJornada40h,
        func.historicoJornadas
      );

      const somaAuto = resumoHistorico.reduce((acc, d) => acc + (d.diferenca ?? 0), 0);
      const somaManual = lancamentosValidos
        .reduce((acc, l) => acc + (l.tipo === "CREDITO" ? l.minutos : -l.minutos), 0);

      const saldoTotal = somaAuto + somaManual;

      // Calcular resumo do PERÍODO SELECIONADO (para a tabela do PDF)
      const resumosUser = calcularResumoDiario(
        pontosUser,
        func.jornadas || func.jornada,
        abonosFunc, // Incluindo abonos aqui também
        func.cargaHorariaSemanal,
        dataInicio,
        dataFim,
        feriados,
        dataCriacao,
        acordosFunc,
        config?.regras?.novaJornada40h,
        func.historicoJornadas
      );

      resumosUser.forEach(r => {
        todosResumos.push({
          ...r,
          userId: func.id,
          userName: func.nome,
          totalMinutos: r.minutosTrabalhados,
          totalFormatado: formatarDuracao(r.minutosTrabalhados),
          saldo: saldoTotal
        });
      });
    });

    // 3. Ordenar colaboradores por ordem alfabética (A-Z) e por data decrescente
    return todosResumos.sort((a, b) => {
      const cmpNome = (a.userName || "").localeCompare(b.userName || "", "pt-BR", { sensitivity: "base" });
      if (cmpNome !== 0) return cmpNome;
      return b.data - a.data;
    });
  }, [itens, funcionarios, buscaNome, dataInicio, dataFim, config, bancoHoras]);

  const totalHorasPeriodo = React.useMemo(() => {
    const totalMin = resumoJornada.reduce((acc, curr) => acc + curr.totalMinutos, 0);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${h}h ${m}m`;
  }, [resumoJornada]);


  const handleDeletarFuncionario = async () => {
    const funcionario = confirmarExclusao.func;
    if (!funcionario) return;

    const tId = toast.loading("Excluindo funcionário...");
    try {
      await deletarFuncionarioFn(funcionario.id);
      toast.success("Funcionário excluído com sucesso!", { id: tId });
    } catch (e) {
      console.error(e);
      toast.error(e.message || "Erro ao excluir funcionário.", { id: tId });
    } finally {
      setConfirmarExclusao({ aberto: false, func: null });
    }
  };

  const handleResetarSenhaPadrao = (f) => {
    if (!f?.dataNascimento) {
      toast.error(`O funcionário ${f.nome || f.email} não possui data de nascimento cadastrada.`);
      return;
    }
    setConfirmarResetSenha({ aberto: true, func: f });
  };

  const executarResetSenha = async () => {
    const f = confirmarResetSenha.func;
    if (!f) return;

    setResetandoSenha(true);
    const tId = toast.loading(`Resetando senha de ${f.nome}...`);
    try {
      const res = await resetarSenhaPadraoFn(f.id);
      toast.success(
        `Senha de ${f.nome} resetada para a data de nascimento! Nova senha temporária: ${res.senhaPadrao}`,
        { id: tId, duration: 8000 }
      );
    } catch (err) {
      console.error("Erro ao resetar senha:", err);
      toast.error(err.message || "Erro ao resetar senha.", { id: tId, duration: 8000 });
    } finally {
      setResetandoSenha(false);
      setConfirmarResetSenha({ aberto: false, func: null });
    }
  };

  const handleNotificar = async (j) => {
    const tId = toast.loading(`Analisando pendências de ${j.userName}...`);
    try {
      const dataFormatada = format(j.data, "dd/MM/yyyy");
      const companyId = perfil?.companyId;
      if (!companyId || companyId === "default") {
        toast.error("Vínculo de empresa inválido. Sincronize seus dados.", { id: tId });
        return;
      }

      // Mapeamento de pendências
      const pendencias = [];

      // Verifica o que falta baseado nos pontos ativos e no que foi batido
      if (temPonto('entrada') && !j.check.entrada) pendencias.push({ label: "entrada", tipo: "ENTRADA" });
      if (temPonto('saida') && !j.check.saida) pendencias.push({ label: "saída", tipo: "SAIDA" });

      if (pendencias.length === 0) {
        toast.success("Nenhuma pendência encontrada para este dia.", { id: tId });
        return;
      }

      // Envia uma notificação para cada pendência
      for (const p of pendencias) {
        await addDoc(collection(db, "notificacoes"), {
          userId: j.userId,
          companyId,
          mensagem: `Você esqueceu de registrar sua ${p.label} do dia ${dataFormatada}. Por favor, justifique.`,
          data: serverTimestamp(),
          lida: false,
          tipo: "ponto_faltante",
          tipoAlerta: p.tipo,
          diaReferencia: j.dataKey
        });
      }

      toast.success(`${pendencias.length} notificações enviadas com sucesso!`, { id: tId });
    } catch (error) {
      console.error("Erro ao notificar:", error);
      toast.error("Erro ao enviar notificações.", { id: tId });
    }
  };

  return (
    <LayoutAdmin style={{ "--cor-primaria": corPrimaria }}>
      <Sidebar>
        <Branding>
          <Logo src={logoUrl} alt={nomePainel} />
          {nomePainel}
        </Branding>

        <Nav>
          <NavItem $ativo={abaAtiva === "DASHBOARD"} onClick={() => setAbaAtiva("DASHBOARD")}>
            <FiGrid /> <span>Visão Geral</span>
          </NavItem>
          <NavItem $ativo={abaAtiva === "FUNCIONARIOS"} onClick={() => setAbaAtiva("FUNCIONARIOS")}>
            <FiUsers /> <span>Funcionários</span>
          </NavItem>
          <NavItem $ativo={abaAtiva === "CADASTRO"} onClick={() => setAbaAtiva("CADASTRO")}>
            <FiUserPlus /> <span>Cadastrar</span>
          </NavItem>

          {temModulo('bancoHoras') && (
            <NavItem $ativo={abaAtiva === "BANCO_HORAS"} onClick={() => setAbaAtiva("BANCO_HORAS")}>
              <FiDatabase /> <span>Banco de Horas</span>
            </NavItem>
          )}

          <NavItem $ativo={abaAtiva === "FALTAS"} onClick={() => setAbaAtiva("FALTAS")}>
            <FiAlertCircle /> <span>Faltas não justificadas</span>
          </NavItem>

          {temModulo('justificativas') && (
            <NavItem $ativo={abaAtiva === "JUSTIFICATIVAS"} onClick={() => setAbaAtiva("JUSTIFICATIVAS")}>
              <FiMessageSquare /> <span>Justificativas</span>
            </NavItem>
          )}

          <NavItem $ativo={abaAtiva === "CONFIG"} onClick={() => setAbaAtiva("CONFIG")}>
            <FiSettings /> <span>Configurações</span>
          </NavItem>

          {isSuperAdmin && (
            <>
              <NavSeparador />
              <NavItem onClick={() => navigate("/master")} style={{ color: 'var(--cor-primaria, #2f81f7)' }}>
                <FiShield /> <span>Painel Master</span>
              </NavItem>
            </>
          )}

          <NavItem onClick={() => setModalCompartilharAberto(true)}>
            <FiShare2 /> <span>Compartilhar Sistema</span>
          </NavItem>

          <NavSeparador />

          <NavItem onClick={() => setModalSenhaAberto(true)}>
            <FiLock /> <span>Trocar Senha</span>
          </NavItem>

          <NavSeparador />

          <div style={{ padding: "4px 8px" }}>
            <BotaoTema texto={true} />
          </div>

          <NavSeparador />

          <NavItem onClick={logout} style={{ color: '#eb4d4b' }}>
            <FiLogOut /> <span>Sair</span>
          </NavItem>

          <NavSeparador />

          <StatusLocal>
            <div className="label">Status da Sede</div>
            <div className={`status ${validacao.ok ? 'online' : 'offline'}`}>
              <FiMapPin />
              {validacao.ok ? 'Você está na Sede' : 'Você está fora da Sede'}
            </div>
            {validacao.distance !== null && (
              <div className="distancia">
                Distância: {Math.round(validacao.distance)}m
              </div>
            )}
          </StatusLocal>
        </Nav>
      </Sidebar>

      <ConteudoPrincipal>
        <BannerNovaAtualizacao />

        {/* Indicador de Localização Mobile */}
        <StatusLocalMobile className={validacao.ok ? 'online' : 'offline'}>
          <div className="location-info">
            <FiMapPin />
            <span>{validacao.ok ? 'Na Sede' : 'Fora da Sede'}</span>
            {validacao.distance !== null && <strong>{Math.round(validacao.distance)}m</strong>}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <BotaoTema compacto={true} />
            <button className="logout-btn" onClick={logout}>
              <FiLogOut />
              Sair
            </button>
          </div>
        </StatusLocalMobile>

        {carregando && <LoadingGlobal />}
        {erro && <AvisoErro>{erro}</AvisoErro>}

        {!carregando && !erro && (
          <>
            {/* Removida aba HISTORICO conforme solicitação */}


            {abaAtiva === "DASHBOARD" && (
              <>
                <TituloSecao>Visão Geral</TituloSecao>
                <ResumoCards>
                  <Card>
                    <LabelCard>Funcionários Ativos</LabelCard>
                    <ValorCard>{funcionarios.filter(f => f.ativo).length}</ValorCard>
                  </Card>
                  <Card>
                    <LabelCard>Registros Totais</LabelCard>
                    <ValorCard>{itens.length}</ValorCard>
                  </Card>
                  <Card>
                    <LabelCard>Pontos com Alerta</LabelCard>
                    <ValorCard>{filtrados.filter(p => !p.dentroDoRaio).length}</ValorCard>
                  </Card>
                </ResumoCards>

                <div style={{ marginTop: '32px' }}>
                  <Topo>
                    <SeletorAcordeaoWrapper>
                      <SeletorAcordeao
                        opcoes={opcoesFuncionarios}
                        value={buscaNome}
                        onChange={(val) => setBuscaNome(val)}
                      />
                    </SeletorAcordeaoWrapper>

                    <SeletorAcordeaoWrapper style={{ maxWidth: 210 }}>
                      <SeletorAcordeao
                        opcoes={opcoesMesesVisaoGeral}
                        value={mesVisaoGeral}
                        onChange={handleSelecionarMesVisaoGeral}
                      />
                    </SeletorAcordeaoWrapper>

                    <DateRangePicker
                      startDate={dataInicio}
                      endDate={dataFim}
                      onChange={(ini, fim) => {
                        setMesVisaoGeral("PERSONALIZADO");
                        setDataInicio(ini);
                        setDataFim(fim);
                      }}
                    />

                    <GrupoBotoesExportar>
                      <BotaoExportar onClick={() => setModalCompartilharAberto(true)} style={{ background: 'rgba(79, 172, 254, 0.15)', color: '#4facfe', borderColor: 'rgba(79, 172, 254, 0.3)' }}>
                        <FiShare2 /> Compartilhar Sistema
                      </BotaoExportar>
                      {temModulo('relatorios') && (
                        <>
                          <BotaoExportar onClick={handleGerarMensalPdf} disabled={resumoJornada.length === 0}>
                            <FiFileText /> Mensal PDF
                          </BotaoExportar>
                          <BotaoExportar onClick={handleBaixarManual} style={{ background: 'rgba(241, 196, 15, 0.15)', color: '#f1c40f', borderColor: 'rgba(241, 196, 15, 0.3)' }}>
                            <FiFileText /> Baixar Manual
                          </BotaoExportar>
                          <BotaoExportar $csv onClick={handleExportarCsvResumo} disabled={resumoJornada.length === 0}>
                            <FiFile /> Resumo CSV
                          </BotaoExportar>
                        </>
                      )}
                    </GrupoBotoesExportar>
                  </Topo>

                  <TabelaContainer>
                    <ResumoHeader>
                      <div className="resumo-info">
                        <h3>Resumo de Jornada</h3>
                        <p>
                          Detalhamento Diário —{" "}
                          {mesVisaoGeral !== "PERSONALIZADO"
                            ? opcoesMesesVisaoGeral.find((m) => m.value === mesVisaoGeral)?.label || "Mês Vigente"
                            : `${dataInicio ? format(new Date(`${dataInicio}T12:00:00`), "dd/MM/yyyy") : "…"} até ${dataFim ? format(new Date(`${dataFim}T12:00:00`), "dd/MM/yyyy") : "…"}`}{" "}
                          • Ordem Alfabética (A–Z)
                        </p>
                      </div>
                    </ResumoHeader>
                    <TabelaStyled>
                      <thead>
                        <tr>
                          <th>Funcionário</th>
                          <th>Data</th>
                          {temPonto('entrada') && <th>Entrada</th>}
                          {temPonto('saida') && <th>Saída</th>}
                          <th>Total Trabalhado</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {resumoJornada.map((j, index) => (
                          <tr key={`${j.userId}-${format(j.data, 'yyyy-MM-dd')}-${index}`}>
                            <td>{j.userName || "—"}</td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                {format(j.data, 'dd/MM/yyyy')}
                                {j.status !== "Ok" && j.status !== "Futuro" && j.status !== "Hoje" && (
                                  <BtnNotificar
                                    onClick={() => handleNotificar(j)}
                                    title="Notificar colaborador sobre este dia"
                                  >
                                    <FiBell size={14} />
                                  </BtnNotificar>
                                )}
                              </div>
                            </td>
                            {temPonto('entrada') && (
                              <td>
                                {j.ponto_indices.entrada?.time ? format(j.ponto_indices.entrada.time, 'HH:mm') : '—'}
                                {j.ponto_indices.entrada?.foiJustificado && <IconJustificado />}
                              </td>
                            )}
                            {temPonto('saida') && (
                              <td>
                                {j.ponto_indices.saida?.time ? format(j.ponto_indices.saida.time, 'HH:mm') : '—'}
                                {j.ponto_indices.saida?.foiJustificado && <IconJustificado />}
                              </td>
                            )}
                            <td>{j.totalFormatado}</td>
                            <td>
                              <StatusBadge
                                $ativo={j.status === "Ok"}
                                $justificado={j.status !== "Ok" && j.status !== "Incompleto" && j.status !== "Falta"}
                              >
                                {j.status === "Ok" ? (
                                  <FiCheckCircle />
                                ) : (j.status !== "Incompleto" && j.status !== "Falta") ? (
                                  <FiAlertTriangle />
                                ) : (
                                  <FiAlertCircle />
                                )}
                                {j.status}
                              </StatusBadge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </TabelaStyled>
                  </TabelaContainer>
                </div>
              </>
            )}

            {abaAtiva === "FUNCIONARIOS" && (
              <>
                {erroFuncs && <AvisoErro>{erroFuncs}</AvisoErro>}

                <Topo>
                  <BuscaWrapper>
                    <FiSearch />
                    <input
                      placeholder="Buscar funcionário pelo nome ou email"
                      value={buscaFunc}
                      onChange={(e) => setBuscaFunc(e.target.value)}
                    />
                  </BuscaWrapper>

                  <div style={{ display: 'flex', gap: '8px' }}>
                    <BotaoGhost onClick={async () => {
                      try {
                        toast.loading('Sincronizando vínculos...', { id: 'fix-company' });
                        const result = await corrigirCompanyFn();
                        if (result.usersCorrigidos > 0 || result.pontosCorrigidos > 0) {
                          toast.success(`Corrigidos: ${result.usersCorrigidos} func. e ${result.pontosCorrigidos} pontos!`, { id: 'fix-company' });
                        } else {
                          toast.success('Tudo certo! Nenhum vínculo pendente de correção.', { id: 'fix-company' });
                        }
                      } catch (err) {
                        console.error(err);
                        toast.error(err?.message || 'Erro ao sincronizar vínculos.', { id: 'fix-company' });
                      }
                    }} title="Buscar funcionários antigos e vincular à sua empresa">
                      <FiCheckSquare size={16} />
                      <span className="esconder-mobile">Sincronizar</span>
                    </BotaoGhost>

                    <Botao onClick={() => setAbaAtiva("CADASTRO")}>
                      <FiUserPlus size={16} />
                      Novo Func.
                    </Botao>

                    <Botao
                      onClick={() => setModalNotificarTodosAberto(true)}
                      style={{
                        background: 'linear-gradient(135deg, #2f81f7, #1f6feb)',
                        color: '#fff',
                        boxShadow: '0 4px 14px rgba(47, 129, 247, 0.25)',
                        border: 0
                      }}
                      title="Enviar notificação ou comunicado para todos os colaboradores"
                    >
                      <FiBell size={16} />
                      <span>Notificar Todos</span>
                    </Botao>
                  </div>
                </Topo>

                <TabelaContainer>
                  <TabelaStyled>
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th>Nome</th>
                        <th>Matrícula</th>
                        <th>Email</th>
                        <th>Jornada</th>
                        <th>Cargo</th>
                        <th>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {funcionarios
                        .filter(f =>
                          f.nome?.toLowerCase().includes(buscaFunc.toLowerCase()) ||
                          f.email?.toLowerCase().includes(buscaFunc.toLowerCase())
                        )
                        .slice()
                        .sort((a, b) => (a.nome || "").localeCompare(b.nome || "", "pt-BR", { sensitivity: "base" }))
                        .map((f) => (
                          <tr key={f.id}>
                            <td>
                              <StatusBadge $ativo={f.ativo}>
                                {f.ativo ? <FiUserCheck /> : <FiUserX />}
                                {f.ativo ? "Ativo" : "Inativo"}
                              </StatusBadge>
                            </td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                {f.nome}
                                {f.status === 'novo' && (
                                  <span style={{
                                    background: 'var(--cor-primaria)',
                                    color: '#fff',
                                    fontSize: '10px',
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    fontWeight: '900',
                                    textTransform: 'uppercase'
                                  }}>Novo</span>
                                )}
                                {f.exigirGeo === false && (
                                  <span title="Geofencing desativado para este colaborador" style={{
                                    background: '#f39c12',
                                    color: '#000',
                                    fontSize: '10px',
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    fontWeight: '700'
                                  }}>GPS Livre</span>
                                )}
                                {f.emFerias === true && (
                                  <span title="Colaborador está com modo Férias ativo" style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    background: 'rgba(14, 165, 233, 0.16)',
                                    color: '#0ea5e9',
                                    border: '1px solid rgba(14, 165, 233, 0.35)',
                                    fontSize: '10px',
                                    padding: '2px 7px',
                                    borderRadius: '4px',
                                    fontWeight: '800',
                                    whiteSpace: 'nowrap'
                                  }}><FiSun size={11} aria-hidden="true" /> De Férias</span>
                                )}
                              </div>
                            </td>
                            <td style={{ fontSize: 13, fontWeight: 700, color: 'var(--cor-primaria)' }}>{maskMatricula(f.matricula) || "—"}</td>
                            <td>{f.email}</td>
                            <td style={{ fontSize: 12, whiteSpace: 'nowrap', fontWeight: 600, color: 'inherit' }}>
                              {f.cargaHorariaSemanal
                                ? f.cargaHorariaSemanal
                                : f.jornada
                                  ? `${f.jornada.entrada} - ${f.jornada.saida}`
                                  : <span style={{ opacity: 0.55 }}>Não definida</span>
                              }
                            </td>
                            <td>
                              {f.funcao
                                ? f.funcao
                                : f.role === 'admin' ? 'Administrador' : 'Colaborador'
                              }
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <BotaoAcao
                                  onClick={async () => {
                                    const novoStatus = !f.emFerias;
                                    try {
                                      await updateDoc(doc(db, "users", f.id), {
                                        emFerias: novoStatus,
                                        feriasAtivadoEm: novoStatus ? new Date().toISOString() : null
                                      });
                                      toast.success(
                                        novoStatus
                                          ? `Modo Férias ativado para ${f.nome}!`
                                          : `Modo Férias desativado para ${f.nome}!`
                                      );
                                    } catch (e) {
                                      console.error(e);
                                      toast.error("Erro ao alterar status de férias.");
                                    }
                                  }}
                                  title={f.emFerias ? "Desativar modo Férias" : "Ativar modo Férias para este colaborador"}
                                  style={
                                    f.emFerias
                                      ? {
                                          color: '#fff',
                                          borderColor: '#0ea5e9',
                                          background: 'linear-gradient(135deg, #0284c7, #0ea5e9)',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '6px',
                                          whiteSpace: 'nowrap'
                                        }
                                      : {
                                          color: '#0ea5e9',
                                          borderColor: 'rgba(14, 165, 233, 0.35)',
                                          background: 'rgba(14, 165, 233, 0.08)',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '6px',
                                          whiteSpace: 'nowrap'
                                        }
                                  }
                                >
                                  <FiSun size={15} />
                                  <span>{f.emFerias ? "Em Férias" : "De Férias"}</span>
                                </BotaoAcao>

                                <BotaoAcao
                                  type="button"
                                  onClick={() => setNotificandoFunc(f)}
                                  title="Enviar Notificação / Aviso para este Colaborador"
                                  aria-label={`Enviar notificação para ${f.nome}`}
                                  style={{ color: '#2f81f7', borderColor: 'rgba(47, 129, 247, 0.3)', background: 'rgba(47, 129, 247, 0.08)' }}
                                >
                                  <FiBell size={16} aria-hidden="true" />
                                </BotaoAcao>

                                <BotaoAcao
                                  type="button"
                                  onClick={() => setFuncEditando(f)}
                                  title="Editar Funcionário"
                                  aria-label={`Editar funcionário ${f.nome}`}
                                >
                                  <FiEdit2 size={16} aria-hidden="true" />
                                </BotaoAcao>

                                <BotaoAcao
                                  type="button"
                                  onClick={() => handleResetarSenhaPadrao(f)}
                                  title="Resetar senha para a data de nascimento padrão"
                                  aria-label={`Resetar senha de ${f.nome}`}
                                  style={{ color: '#e67e22', borderColor: 'rgba(230, 126, 34, 0.3)', background: 'rgba(230, 126, 34, 0.08)' }}
                                >
                                  <FiKey size={16} aria-hidden="true" />
                                </BotaoAcao>

                                <BotaoAcao onClick={async () => {
                                  try {
                                    await updateDoc(doc(db, "users", f.id), { ativo: !f.ativo });
                                    toast.success(`Usuário ${f.ativo ? 'desativado' : 'ativado'}!`);
                                  } catch (e) {
                                    toast.error("Erro ao mudar status.");
                                  }
                                }}>
                                  {f.ativo ? "Desativar" : "Ativar"}
                                </BotaoAcao>

                                <BtnAcao $perigoso onClick={() => setConfirmarExclusao({ aberto: true, func: f })} title="Excluir funcionário">
                                  <FiTrash2 size={16} />
                                  <span>Excluir</span>
                                </BtnAcao>
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </TabelaStyled>
                </TabelaContainer>
              </>
            )}

            {abaAtiva === "CONFIG" && (
              <ConfigContainer>
                <ConfigHeaderWrapper>
                  <div className="info">
                    <span className="tag-secao">
                      <FiSettings size={12} /> Configurações do Sistema
                    </span>
                    <h2>Central de Configurações</h2>
                    <p>Gerencie regras de ponto, geolocalização da sede, calendário corporativo, dados e segurança.</p>
                  </div>

                  <ConfigHeaderAcoes>
                    <div className="status-empresa-box">
                      <div className="dot" />
                      <div className="empresa-info">
                        <span className="label-empresa">INSTITUIÇÃO ATIVA</span>
                        <strong>{tempNomePainel || nomePainel || "PontoFlow Admin"}</strong>
                      </div>
                    </div>

                    <Botao
                      onClick={handleSalvarConfig}
                      disabled={salvandoConfig}
                      style={{ height: 44, padding: "0 18px", whiteSpace: "nowrap" }}
                    >
                      <FiCheckSquare size={16} />
                      <span>{salvandoConfig ? "Salvando..." : "Salvar Alterações"}</span>
                    </Botao>
                  </ConfigHeaderAcoes>
                </ConfigHeaderWrapper>

                <ConfigLayout>
                  {/* Menu Lateral de Categorias */}
                  <ConfigSidebar>
                    <ConfigMenuGrupo>
                      <span className="menu-label">Operação</span>
                      <ConfigMenuItem
                        type="button"
                        $ativo={subAbaConfig === "regime"}
                        onClick={() => setSubAbaConfig("regime")}
                      >
                        <ConfigMenuIcon $cor="#2f81f7"><FiClock size={16} /></ConfigMenuIcon>
                        <div className="menu-texto">
                          <strong>Regime de Ponto</strong>
                          <span>Formato de batidas</span>
                        </div>
                      </ConfigMenuItem>

                      <ConfigMenuItem
                        type="button"
                        $ativo={subAbaConfig === "geo"}
                        onClick={() => setSubAbaConfig("geo")}
                      >
                        <ConfigMenuIcon $cor="#16a34a"><FiMapPin size={16} /></ConfigMenuIcon>
                        <div className="menu-texto">
                          <strong>Geofencing & Sede</strong>
                          <span>Raio de {configRaio || 0}m</span>
                        </div>
                      </ConfigMenuItem>

                      <ConfigMenuItem
                        type="button"
                        $ativo={subAbaConfig === "calendario"}
                        onClick={() => setSubAbaConfig("calendario")}
                      >
                        <ConfigMenuIcon $cor="#d97706"><FiCalendar size={16} /></ConfigMenuIcon>
                        <div className="menu-texto">
                          <strong>Calendário & Férias</strong>
                          <span>{listaFeriados.length + listaAusencias.length} datas cadastradas</span>
                        </div>
                      </ConfigMenuItem>
                    </ConfigMenuGrupo>

                    <ConfigMenuGrupo>
                      <span className="menu-label">Sistema & Dados</span>
                      <ConfigMenuItem
                        type="button"
                        $ativo={subAbaConfig === "identidade"}
                        onClick={() => setSubAbaConfig("identidade")}
                      >
                        <ConfigMenuIcon $cor="#ea580c"><FiSettings size={16} /></ConfigMenuIcon>
                        <div className="menu-texto">
                          <strong>Identidade do Painel</strong>
                          <span>Nome da instituição</span>
                        </div>
                      </ConfigMenuItem>

                      <ConfigMenuItem
                        type="button"
                        $ativo={subAbaConfig === "backup"}
                        onClick={() => setSubAbaConfig("backup")}
                      >
                        <ConfigMenuIcon $cor="#9333ea"><FiDatabase size={16} /></ConfigMenuIcon>
                        <div className="menu-texto">
                          <strong>Backup & Restauração</strong>
                          <span>Exportar / Importar JSON</span>
                        </div>
                      </ConfigMenuItem>
                    </ConfigMenuGrupo>

                    <ConfigMenuGrupo>
                      <span className="menu-label">Conta</span>
                      <ConfigMenuItem
                        type="button"
                        $ativo={subAbaConfig === "seguranca"}
                        onClick={() => setSubAbaConfig("seguranca")}
                      >
                        <ConfigMenuIcon $cor="#0d9488"><FiShield size={16} /></ConfigMenuIcon>
                        <div className="menu-texto">
                          <strong>Segurança & Sessão</strong>
                          <span>Acessos, senha e saída</span>
                        </div>
                      </ConfigMenuItem>
                    </ConfigMenuGrupo>
                  </ConfigSidebar>

                  {/* Painel Principal da Categoria Ativa */}
                  <ConfigPainel>
                    {subAbaConfig === "regime" && (
                      <ConfigPainelCard>
                        <ConfigPainelTopo>
                          <IconeBox style={{ color: "#2f81f7", background: "rgba(47, 129, 247, 0.12)" }}>
                            <FiClock size={22} />
                          </IconeBox>
                          <div>
                            <h3>Regime de Registro de Ponto</h3>
                            <p>Defina como os colaboradores registram as batidas diárias no aplicativo.</p>
                          </div>
                        </ConfigPainelTopo>

                        <ConfigPainelCorpo>
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "16px" }}>
                            <CardOpcaoRegime
                              $ativo={configPontosAtivos.length === 2 && configPontosAtivos.includes('entrada') && configPontosAtivos.includes('saida')}
                              onClick={() => setConfigPontosAtivos(['entrada', 'saida'])}
                            >
                              <div className="regime-topo">
                                <strong>Somente Entrada e Saída (2 batidas)</strong>
                                {(configPontosAtivos.length === 2 && configPontosAtivos.includes('entrada') && configPontosAtivos.includes('saida')) && (
                                  <span className="badge-ativo">Ativo</span>
                                )}
                              </div>
                                <p>
                                  Fluxo direto e sem atrito. O colaborador registra a Entrada ao iniciar a jornada e a Saída ao encerrar o expediente.
                                </p>
                              </CardOpcaoRegime>
                            </div>

                            <ConfigToggleCard $ativo={configPermitirFolga}>
                              <div className="toggle-info">
                                <div className="toggle-topo">
                                  <strong>Solicitação de Folga Compensatória</strong>
                                  <ToggleStatusBadge $ativo={configPermitirFolga}>
                                    {configPermitirFolga ? "Ativada" : "Desativada"}
                                  </ToggleStatusBadge>
                                </div>
                                <p>
                                  Permite que colaboradores com <strong>saldo positivo de horas extras</strong> solicitem folga compensatória diretamente pelo aplicativo, respeitando sempre o limite do saldo disponível no Banco de Horas.
                                </p>
                              </div>

                              <ToggleSwitchBtn
                                type="button"
                                role="switch"
                                aria-checked={configPermitirFolga}
                                aria-label="Ativar ou desativar solicitação de folga compensatória"
                                $ativo={configPermitirFolga}
                                disabled={salvandoFolgaToggle}
                                onClick={handleToggleFolgaCompensatoria}
                              >
                                <span className="thumb" />
                              </ToggleSwitchBtn>
                            </ConfigToggleCard>

                            {(() => {
                              const njAtiva = configNovaJornada40h?.ativa === true;
                              const vigKey = configNovaJornada40h?.dataVigencia;
                              const vigFmt = vigKey
                                ? format(new Date(`${vigKey}T12:00:00`), "dd/MM/yyyy", { locale: ptBR })
                                : null;
                              const hojeKeyCfg = format(new Date(), "yyyy-MM-dd");
                              const jaVigente = njAtiva && vigKey && hojeKeyCfg >= vigKey;

                              return (
                                <ConfigJornadaCard $ativo={njAtiva}>
                                  <div className="jornada-info">
                                    <div className="toggle-topo">
                                      <strong>Nova Jornada de Trabalho (44h → 40h semanais)</strong>
                                      <ToggleStatusBadge $ativo={njAtiva}>
                                        {njAtiva
                                          ? (jaVigente ? `Ativa desde ${vigFmt}` : `Vigência em ${vigFmt}`)
                                          : "Inativa"}
                                      </ToggleStatusBadge>
                                    </div>
                                    <p>
                                      Atualiza a jornada esperada dos colaboradores de <strong>44h semanais</strong> (antes 10h seg–qui e 9h sex) para <strong>9h todos os dias (segunda a sexta)</strong> a partir do dia seguinte ao acionamento.
                                      Todos os saldos, débitos, créditos e registros anteriores são preservados integralmente.
                                    </p>
                                    {njAtiva && vigFmt && (
                                      <div className="jornada-meta">
                                        <span>
                                          <strong>Data de vigência:</strong> {vigFmt} (dias anteriores permanecem no formato antigo)
                                        </span>
                                        {configNovaJornada40h?.ativadoPor && (
                                          <span>
                                            <strong>Ativada por:</strong> {configNovaJornada40h.ativadoPor}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  <div className="jornada-acoes">
                                    {!njAtiva ? (
                                      <BtnAtivarJornada
                                        type="button"
                                        disabled={salvandoNovaJornada}
                                        onClick={() => {
                                          setDataVigenciaNovaJornada(format(addDays(new Date(), 1), "yyyy-MM-dd"));
                                          setModalAtivarJornadaAberto(true);
                                        }}
                                      >
                                        <FiCheckCircle size={15} />
                                        <span>Ativar Nova Jornada (40h)</span>
                                      </BtnAtivarJornada>
                                    ) : isSuperAdmin ? (
                                      <BtnDesativarJornada
                                        type="button"
                                        disabled={salvandoNovaJornada}
                                        onClick={() => {
                                          setCodigoDesativarJornada("");
                                          setErroCodigoJornada("");
                                          setModalDesativarJornadaAberto(true);
                                        }}
                                      >
                                        <FiLock size={15} />
                                        <span>Desativar Nova Jornada</span>
                                      </BtnDesativarJornada>
                                    ) : (
                                      <BtnJornadaBloqueado
                                        type="button"
                                        disabled
                                        title="Apenas o usuário Master pode desativar esta configuração com código de segurança."
                                      >
                                        <FiLock size={14} />
                                        <span>Desativação restrita ao Master</span>
                                      </BtnJornadaBloqueado>
                                    )}
                                  </div>
                                </ConfigJornadaCard>
                              );
                            })()}
                          </ConfigPainelCorpo>
                      </ConfigPainelCard>
                    )}

                    {subAbaConfig === "geo" && (
                      <ConfigPainelCard>
                        <ConfigPainelTopo>
                          <IconeBox style={{ color: "#16a34a", background: "rgba(22, 163, 74, 0.12)" }}>
                            <FiMapPin size={22} />
                          </IconeBox>
                          <div>
                            <h3>Geofencing & Localização da Sede</h3>
                            <p>Configure o raio de tolerância GPS e arraste o marcador no mapa para posicionar a sede.</p>
                          </div>
                        </ConfigPainelTopo>

                        <ConfigPainelCorpo>
                          <ConfigGridCampos $cols={3}>
                            <ConfigCampo>
                              <label>Raio de Tolerância (metros)</label>
                              <input
                                type="number"
                                placeholder="Ex: 120"
                                value={configRaio}
                                onChange={(e) => setConfigRaio(e.target.value)}
                              />
                            </ConfigCampo>
                            <ConfigCampo>
                              <label>Latitude da Sede</label>
                              <input
                                type="text"
                                placeholder="Latitude"
                                value={configLat}
                                onChange={(e) => setConfigLat(e.target.value)}
                              />
                            </ConfigCampo>
                            <ConfigCampo>
                              <label>Longitude da Sede</label>
                              <input
                                type="text"
                                placeholder="Longitude"
                                value={configLng}
                                onChange={(e) => setConfigLng(e.target.value)}
                              />
                            </ConfigCampo>
                          </ConfigGridCampos>

                          <MapaWrapper>
                            <MapaConfig
                              lat={Number(configLat)}
                              lng={Number(configLng)}
                              raio={Number(configRaio)}
                              onMove={(pos) => {
                                setConfigLat(pos.lat);
                                setConfigLng(pos.lng);
                              }}
                            />
                          </MapaWrapper>

                          <ConfigAcoesRodape>
                            <BotaoGhost
                              onClick={() => {
                                setConfigLat(-19.9440459);
                                setConfigLng(-43.9147834);
                                toast.success("Mapa resetado para a Sede");
                              }}
                            >
                              <FiMapPin size={16} />
                              Resetar para Sede (Rua Caraça, 910)
                            </BotaoGhost>

                            <Botao onClick={handleSalvarConfig} disabled={salvandoConfig}>
                              <FiCheckSquare size={16} />
                              {salvandoConfig ? "Salvando..." : "Salvar Localização & Raio"}
                            </Botao>
                          </ConfigAcoesRodape>
                        </ConfigPainelCorpo>
                      </ConfigPainelCard>
                    )}

                    {subAbaConfig === "calendario" && (
                      <ConfigPainelCard>
                        <ConfigPainelTopo>
                          <IconeBox style={{ color: "#d97706", background: "rgba(217, 119, 6, 0.12)" }}>
                            <FiCalendar size={22} />
                          </IconeBox>
                          <div>
                            <h3>Calendário Corporativo & Ausências</h3>
                            <p>Cadastre feriados, recessos, férias e abonos para manter o banco de horas preciso.</p>
                          </div>
                        </ConfigPainelTopo>

                        <ConfigPainelCorpo>
                          <CalendarioSplit>
                            {/* Formulário de Nova Data */}
                            <SubPainelForm>
                              <h4 className="subtitulo-form">Adicionar Nova Data / Período</h4>

                              <ConfigCampo>
                                <label>Tipo de Registro</label>
                                <ChipsTipoAusencia>
                                  {[
                                    { value: "FERIADO", label: "Feriado", icon: <FiMapPin size={13} /> },
                                    { value: "RECESSO", label: "Recesso", icon: <FiClock size={13} /> },
                                    { value: "FERIAS", label: "Férias", icon: <FiSun size={13} /> },
                                    { value: "ACORDO", label: "Acordo", icon: <FiFileText size={13} /> },
                                    { value: "OUTRO", label: "Abono", icon: <FiCheckSquare size={13} /> }
                                  ].map(opt => (
                                    <ChipTipoBtn
                                      key={opt.value}
                                      type="button"
                                      $ativo={novaAusencia.tipo === opt.value}
                                      onClick={() => setNovaAusencia({
                                        ...novaAusencia,
                                        tipo: opt.value,
                                        userId: (opt.value === "FERIAS" || opt.value === "ACORDO") ? novaAusencia.userId : ""
                                      })}
                                    >
                                      {opt.icon}
                                      <span>{opt.label}</span>
                                    </ChipTipoBtn>
                                  ))}
                                </ChipsTipoAusencia>
                              </ConfigCampo>

                              {(novaAusencia.tipo === "FERIAS" || novaAusencia.tipo === "ACORDO") && (
                                <ConfigCampo>
                                  <label>Selecionar Colaborador</label>
                                  <SeletorAcordeao
                                    opcoes={opcoesFuncionarios}
                                    value={novaAusencia.userId}
                                    onChange={(val) => setNovaAusencia({ ...novaAusencia, userId: val })}
                                  />
                                </ConfigCampo>
                              )}

                              {novaAusencia.tipo === "ACORDO" && (
                                <ConfigGridCampos $cols={2}>
                                  <ConfigCampo>
                                    <label>Entrada Fixada (Acordo)</label>
                                    <input
                                      type="time"
                                      value={novaAusencia.horaEntrada || "08:00"}
                                      onChange={(e) => setNovaAusencia({ ...novaAusencia, horaEntrada: e.target.value })}
                                    />
                                  </ConfigCampo>
                                  <ConfigCampo>
                                    <label>Saída Fixada (Acordo)</label>
                                    <input
                                      type="time"
                                      value={novaAusencia.horaSaida || "17:00"}
                                      onChange={(e) => setNovaAusencia({ ...novaAusencia, horaSaida: e.target.value })}
                                    />
                                  </ConfigCampo>
                                </ConfigGridCampos>
                              )}

                              <ConfigGridCampos $cols={2}>
                                <ConfigCampo>
                                  <label>Data Início</label>
                                  <input
                                    type="date"
                                    value={novaAusencia.dataInicio}
                                    onChange={(e) => setNovaAusencia({ ...novaAusencia, dataInicio: e.target.value, dataFim: e.target.value > novaAusencia.dataFim ? e.target.value : novaAusencia.dataFim })}
                                  />
                                </ConfigCampo>
                                <ConfigCampo>
                                  <label>Data Fim (opcional)</label>
                                  <input
                                    type="date"
                                    value={novaAusencia.dataFim}
                                    onChange={(e) => setNovaAusencia({ ...novaAusencia, dataFim: e.target.value })}
                                  />
                                </ConfigCampo>
                              </ConfigGridCampos>

                              <ConfigCampo>
                                <label>Descrição / Motivo</label>
                                <input
                                  type="text"
                                  placeholder="Ex: Férias Anuais, Feriado Municipal..."
                                  value={novaAusencia.motivo}
                                  onChange={(e) => setNovaAusencia({ ...novaAusencia, motivo: e.target.value })}
                                />
                              </ConfigCampo>

                              <BtnAdicionarData
                                type="button"
                                onClick={() => {
                                  if (!novaAusencia.dataInicio) return toast.error("Selecione a data.");
                                  if ((novaAusencia.tipo === "FERIAS" || novaAusencia.tipo === "ACORDO") && !novaAusencia.userId) {
                                    return toast.error("Selecione o colaborador.");
                                  }
                                  if (novaAusencia.tipo === "ACORDO") {
                                    if (!novaAusencia.horaEntrada || !novaAusencia.horaSaida) {
                                      return toast.error("Informe o horário de entrada e saída do acordo.");
                                    }
                                    if (novaAusencia.horaSaida <= novaAusencia.horaEntrada) {
                                      return toast.error("O horário de saída deve ser maior que o de entrada.");
                                    }
                                  }

                                  if (novaAusencia.tipo === "FERIADO" && novaAusencia.dataInicio === novaAusencia.dataFim) {
                                    if (listaFeriados.includes(novaAusencia.dataInicio)) {
                                      toast.error("Este feriado já está cadastrado.");
                                      return;
                                    }
                                    setListaFeriados([...listaFeriados, novaAusencia.dataInicio].sort());
                                  } else {
                                    const id = Math.random().toString(36).substr(2, 9);
                                    const novoRegistro = {
                                      id,
                                      userId: novaAusencia.userId || "",
                                      dataInicio: novaAusencia.dataInicio,
                                      dataFim: novaAusencia.dataFim || novaAusencia.dataInicio,
                                      tipo: novaAusencia.tipo,
                                      motivo: novaAusencia.motivo || "",
                                      ...(novaAusencia.tipo === "ACORDO" ? {
                                        horaEntrada: novaAusencia.horaEntrada,
                                        horaSaida: novaAusencia.horaSaida
                                      } : {})
                                    };
                                    setListaAusencias([...listaAusencias, novoRegistro].sort((a, b) => a.dataInicio.localeCompare(b.dataInicio)));
                                  }

                                  toast.success("Adicionado à lista! Clique em Salvar para confirmar.", { icon: "📅" });
                                  setNovaAusencia({ ...novaAusencia, motivo: "" });
                                }}
                              >
                                <FiPlus size={16} />
                                <span>Adicionar ao Calendário</span>
                              </BtnAdicionarData>
                            </SubPainelForm>

                            {/* Lista de Datas Confirmadas */}
                            <SubPainelLista>
                              <div className="lista-topo">
                                <h4>Datas Cadastradas</h4>
                                <span className="pill-count">{listaFeriados.length + listaAusencias.length}</span>
                              </div>

                              <ListaDatasScroll>
                                {listaFeriados.map(f => (
                                  <ItemDataCard key={f} $tipo="FERIADO">
                                    <div className="data-left">
                                      <div className="data-icone">
                                        <FiCalendar size={15} />
                                      </div>
                                      <div className="data-textos">
                                        <strong>{format(new Date(`${f}T12:00:00`), "dd 'de' MMMM", { locale: ptBR })}</strong>
                                        <span>Feriado Nacional • {format(new Date(`${f}T12:00:00`), "yyyy")}</span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      className="btn-del"
                                      onClick={() => setListaFeriados(listaFeriados.filter(x => x !== f))}
                                      title="Remover feriado"
                                    >
                                      <FiTrash2 size={15} />
                                    </button>
                                  </ItemDataCard>
                                ))}

                                {listaAusencias.map(aus => (
                                  <ItemDataCard key={aus.id} $tipo={aus.tipo}>
                                    <div className="data-left">
                                      <div className="data-icone">
                                        {aus.tipo === "FERIAS" ? <FiSun size={15} /> : aus.tipo === "ACORDO" ? <FiFileText size={15} /> : <FiClock size={15} />}
                                      </div>
                                      <div className="data-textos">
                                        <strong>
                                          {format(new Date(`${aus.dataInicio}T12:00:00`), "dd/MM")}
                                          {aus.dataFim !== aus.dataInicio && ` — ${format(new Date(`${aus.dataFim}T12:00:00`), "dd/MM")}`}
                                        </strong>
                                        <span>
                                          {aus.tipo === "FERIAS"
                                            ? `Férias: ${funcionarios.find(f => f.id === aus.userId)?.nome || "Colaborador"}`
                                            : aus.tipo === "ACORDO"
                                              ? `Acordo: ${funcionarios.find(f => f.id === aus.userId)?.nome || "Colaborador"} • ${aus.horaEntrada} às ${aus.horaSaida}`
                                              : (aus.tipo === "FERIADO" ? "Feriado" : aus.tipo === "RECESSO" ? "Recesso Corporativo" : "Abono / Ausência")}
                                          {aus.motivo && ` • ${aus.motivo}`}
                                        </span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      className="btn-del"
                                      onClick={() => setListaAusencias(listaAusencias.filter(x => x.id !== aus.id))}
                                      title="Remover ausência"
                                    >
                                      <FiTrash2 size={15} />
                                    </button>
                                  </ItemDataCard>
                                ))}

                                {listaFeriados.length === 0 && listaAusencias.length === 0 && (
                                  <VazioDatas>
                                    <FiCalendar size={26} />
                                    <p>Nenhuma data cadastrada ainda.</p>
                                  </VazioDatas>
                                )}
                              </ListaDatasScroll>
                            </SubPainelLista>
                          </CalendarioSplit>

                          <ConfigAcoesRodape>
                            <Botao onClick={handleSalvarConfig} disabled={salvandoConfig}>
                              <FiCheckSquare size={16} />
                              {salvandoConfig ? "Gravando Alterações..." : "Salvar Calendário Corporativo"}
                            </Botao>
                          </ConfigAcoesRodape>
                        </ConfigPainelCorpo>
                      </ConfigPainelCard>
                    )}

                    {subAbaConfig === "identidade" && (
                      <ConfigPainelCard>
                        <ConfigPainelTopo>
                          <IconeBox style={{ color: "#ea580c", background: "rgba(234, 88, 12, 0.12)" }}>
                            <FiSettings size={22} />
                          </IconeBox>
                          <div>
                            <h3>Identidade do Painel</h3>
                            <p>Personalize o nome da instituição exibido no topo, na sidebar e nos relatórios PDF.</p>
                          </div>
                        </ConfigPainelTopo>

                        <ConfigPainelCorpo>
                          <ConfigCampo style={{ maxWidth: 520 }}>
                            <label>Nome do Painel / Instituição</label>
                            <input
                              type="text"
                              value={tempNomePainel}
                              onChange={(e) => setTempNomePainel(e.target.value)}
                              placeholder="Ex: Minha Empresa"
                            />
                          </ConfigCampo>

                          <ConfigAcoesRodape>
                            <Botao onClick={handleSalvarConfig} disabled={salvandoConfig}>
                              <FiCheckSquare size={16} />
                              {salvandoConfig ? "Salvando..." : "Salvar Identidade"}
                            </Botao>
                          </ConfigAcoesRodape>
                        </ConfigPainelCorpo>
                      </ConfigPainelCard>
                    )}

                    {subAbaConfig === "backup" && (
                      <ConfigPainelCard>
                        <ConfigPainelTopo>
                          <IconeBox style={{ color: "#9333ea", background: "rgba(147, 51, 234, 0.12)" }}>
                            <FiDatabase size={22} />
                          </IconeBox>
                          <div>
                            <h3>Backup & Restauração de Dados</h3>
                            <p>Exporte cópias de segurança em JSON ou restaure dados salvos anteriormente.</p>
                          </div>
                        </ConfigPainelTopo>

                        <ConfigPainelCorpo>
                          <AcaoCardsGrid>
                            <CardAcaoConfig type="button" onClick={handleBaixarBackup} disabled={processandoBackup}>
                              <div className="card-icone" style={{ color: "#2f81f7", background: "rgba(47, 129, 247, 0.12)" }}>
                                <FiDownload size={22} />
                              </div>
                              <strong>Baixar Backup Completo</strong>
                              <span>Gera um arquivo JSON com todos os registros da instituição para guarda local.</span>
                            </CardAcaoConfig>

                            <CardAcaoConfig type="button" onClick={() => backupInputRef.current?.click()} disabled={processandoBackup}>
                              <div className="card-icone" style={{ color: "#9333ea", background: "rgba(147, 51, 234, 0.12)" }}>
                                <FiUpload size={22} />
                              </div>
                              <strong>Restaurar Backup JSON</strong>
                              <span>Importa um arquivo salvo mesclando os dados sem apagar os registros atuais.</span>
                            </CardAcaoConfig>
                          </AcaoCardsGrid>
                          <input ref={backupInputRef} type="file" accept="application/json,.json" onChange={handleRestaurarBackup} hidden />
                        </ConfigPainelCorpo>
                      </ConfigPainelCard>
                    )}

                    {subAbaConfig === "seguranca" && (
                      <ConfigPainelCard>
                        <ConfigPainelTopo>
                          <IconeBox style={{ color: "#0d9488", background: "rgba(13, 148, 136, 0.12)" }}>
                            <FiShield size={22} />
                          </IconeBox>
                          <div>
                            <h3>Segurança, Acessos & Sessão</h3>
                            <p>Gerencie credenciais, cadastro de novos colaboradores e sessão ativa neste dispositivo.</p>
                          </div>
                        </ConfigPainelTopo>

                        <ConfigPainelCorpo>
                          <AcaoCardsGrid>
                            <CardAcaoConfig type="button" onClick={() => setAbaAtiva("CADASTRO")}>
                              <div className="card-icone" style={{ color: "#2f81f7", background: "rgba(47, 129, 247, 0.12)" }}>
                                <FiUserPlus size={22} />
                              </div>
                              <strong>Cadastrar Funcionário</strong>
                              <span>Adicione novos colaboradores ou administradores à sua equipe.</span>
                            </CardAcaoConfig>

                            <CardAcaoConfig type="button" onClick={() => setModalSenhaAberto(true)}>
                              <div className="card-icone" style={{ color: "#0d9488", background: "rgba(13, 148, 136, 0.12)" }}>
                                <FiLock size={22} />
                              </div>
                              <strong>Trocar Minha Senha</strong>
                              <span>Atualize sua senha de acesso administrativo com segurança.</span>
                            </CardAcaoConfig>
                          </AcaoCardsGrid>

                          <ZonaSessao>
                            <div>
                              <strong>Encerrar Sessão</strong>
                              <span>Desconecta sua conta administrativa deste navegador com segurança.</span>
                            </div>
                            <BtnSairSessao type="button" onClick={logout}>
                              <FiLogOut size={16} />
                              <span>Sair da Conta</span>
                            </BtnSairSessao>
                          </ZonaSessao>
                        </ConfigPainelCorpo>
                      </ConfigPainelCard>
                    )}
                  </ConfigPainel>
                </ConfigLayout>
              </ConfigContainer>
            )}

            {abaAtiva === "BANCO_HORAS" && (
              <PainelBancoHoras funcionarios={funcionarios} pontos={itens} />
            )}

            {abaAtiva === "FALTAS" && (
              <PainelFaltasNaoJustificadas
                funcionarios={funcionarios}
                pontos={itens}
                bancoHoras={bancoHoras}
              />
            )}

            {abaAtiva === "JUSTIFICATIVAS" && (
              <>
                <Topo>
                  <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Justificativas de Ponto</h2>
                </Topo>
                <PainelJustificativas funcionarios={funcionarios} />
              </>
            )}

            {abaAtiva === "CADASTRO" && (
              <PainelCadastro />
            )}

          </>
        )}

        {/* Toast com timeout */}
        {mostrarToast && <ToastSucesso>Relatório PDF gerado com sucesso!</ToastSucesso>}


        <ModalEditarFuncionario
          aberto={!!funcEditando}
          funcionario={funcEditando}
          onFechar={() => setFuncEditando(null)}
        />

        <ModalTrocaSenha
          aberto={modalSenhaAberto}
          onFechar={() => setModalSenhaAberto(false)}
          onSucesso={() => setModalSenhaAberto(false)}
        />

        <ModalCompartilharSistema
          aberto={modalCompartilharAberto}
          onFechar={() => setModalCompartilharAberto(false)}
        />

        <ModalMapaPonto
          aberto={!!pontoParaMapa}
          ponto={pontoParaMapa}
          onFechar={() => setPontoParaMapa(null)}
          userId={pontoParaMapa?.userId}
        />

        <TabbarAdminMobile abaAtiva={abaAtiva} setAbaAtiva={setAbaAtiva} />
      </ConteudoPrincipal>

      <ModalConfirmacao
        aberto={confirmarExclusao.aberto}
        onFechar={() => setConfirmarExclusao({ aberto: false, func: null })}
        onConfirmar={handleDeletarFuncionario}
        titulo="Excluir Funcionário"
        mensagem={`Tem certeza que deseja EXCLUIR permanentemente o funcionário ${confirmarExclusao.func?.nome}? Esta ação não pode ser desfeita e todos os registros dele sumirão.`}
        perigoso={true}
        textoConfirmar="Excluir Permanentemente"
      />

      <ModalConfirmacao
        aberto={confirmarResetSenha.aberto}
        onFechar={() => setConfirmarResetSenha({ aberto: false, func: null })}
        onConfirmar={executarResetSenha}
        titulo="Resetar Senha do Funcionário"
        mensagem={`Tem certeza que deseja resetar a senha de ${confirmarResetSenha.func?.nome} para a senha padrão da data de nascimento? O colaborador precisará cadastrar uma nova senha no próximo acesso.`}
        perigoso={true}
        textoConfirmar="Resetar Senha"
        carregando={resetandoSenha}
      />

      <ModalEnviarNotificacao
        aberto={!!notificandoFunc}
        onFechar={() => setNotificandoFunc(null)}
        funcionario={notificandoFunc}
        perfilAdmin={perfil}
      />

      <ModalEnviarNotificacao
        aberto={modalNotificarTodosAberto}
        onFechar={() => setModalNotificarTodosAberto(false)}
        todosFuncionarios={true}
        listaFuncionarios={funcionarios}
        perfilAdmin={perfil}
      />

      {modalAtivarJornadaAberto && (
        <ModalCodigoOverlay onClick={() => !salvandoNovaJornada && setModalAtivarJornadaAberto(false)}>
          <ModalCodigoBox onClick={(e) => e.stopPropagation()}>
            <div className="modal-topo">
              <div className="icone-sucesso">
                <FiClock size={20} />
              </div>
              <div>
                <h3>Ativar Nova Jornada (40h semanais)</h3>
                <p>
                  O Banco de Horas anterior <strong>não será alterado</strong>. A partir da data de início abaixo, os colaboradores de 44h passam a ter <strong>9h esperadas por dia (segunda a sexta, contando com o intervalo)</strong>.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAtivarNovaJornada40h();
              }}
            >
              <label htmlFor="data-vigencia-nova-jornada">Data de início da nova jornada</label>
              <input
                id="data-vigencia-nova-jornada"
                type="date"
                style={{ letterSpacing: "normal" }}
                value={dataVigenciaNovaJornada}
                onChange={(e) => setDataVigenciaNovaJornada(e.target.value)}
              />

              <div className="atalhos-data">
                <button
                  type="button"
                  onClick={() => setDataVigenciaNovaJornada(format(new Date(), "yyyy-MM-dd"))}
                >
                  A partir de Hoje ({format(new Date(), "dd/MM")})
                </button>
                <button
                  type="button"
                  onClick={() => setDataVigenciaNovaJornada(format(addDays(new Date(), 1), "yyyy-MM-dd"))}
                >
                  A partir de Amanhã ({format(addDays(new Date(), 1), "dd/MM")})
                </button>
              </div>

              <span className="aviso-trava">
                Após ativada, somente o usuário Master poderá desativar usando o código de segurança.
              </span>

              <div className="modal-acoes">
                <button
                  type="button"
                  className="btn-cancelar"
                  disabled={salvandoNovaJornada}
                  onClick={() => setModalAtivarJornadaAberto(false)}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn-ativar-confirm"
                  disabled={salvandoNovaJornada || !dataVigenciaNovaJornada}
                >
                  {salvandoNovaJornada ? "Ativando..." : "Confirmar e Ativar"}
                </button>
              </div>
            </form>
          </ModalCodigoBox>
        </ModalCodigoOverlay>
      )}

      {modalDesativarJornadaAberto && (
        <ModalCodigoOverlay onClick={() => !salvandoNovaJornada && setModalDesativarJornadaAberto(false)}>
          <ModalCodigoBox onClick={(e) => e.stopPropagation()}>
            <div className="modal-topo">
              <div className="icone-alerta">
                <FiLock size={20} />
              </div>
              <div>
                <h3>Desativar Nova Jornada (40h)</h3>
                <p>Ação exclusiva do Master. Informe o código de segurança para desativar.</p>
              </div>
            </div>

            <form onSubmit={handleConfirmarDesativarNovaJornada40h}>
              <label htmlFor="codigo-desativar-jornada">Código de Segurança</label>
              <input
                id="codigo-desativar-jornada"
                type="password"
                inputMode="numeric"
                autoFocus
                placeholder="Digite o código de 6 dígitos"
                value={codigoDesativarJornada}
                onChange={(e) => {
                  setCodigoDesativarJornada(e.target.value);
                  if (erroCodigoJornada) setErroCodigoJornada("");
                }}
              />
              {erroCodigoJornada && <span className="erro-msg">{erroCodigoJornada}</span>}

              <div className="modal-acoes">
                <button
                  type="button"
                  className="btn-cancelar"
                  disabled={salvandoNovaJornada}
                  onClick={() => setModalDesativarJornadaAberto(false)}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn-confirmar"
                  disabled={salvandoNovaJornada || !codigoDesativarJornada.trim()}
                >
                  {salvandoNovaJornada ? "Desativando..." : "Confirmar Desativação"}
                </button>
              </div>
            </form>
          </ModalCodigoBox>
        </ModalCodigoOverlay>
      )}
    </LayoutAdmin>
  );
}

/* ---------------- styled ---------------- */

const Tela = styled.div`
min-height: 100vh;
background: ${({ theme }) => theme.cores.fundo};
color: ${({ theme }) => theme.cores.texto};
`;

const LayoutAdmin = styled.div`
  display: flex;
  min-height: 100vh;
  background: ${({ theme }) => theme.cores.fundo};
  color: ${({ theme }) => theme.cores.texto};
  width: 100%;
  overflow-x: hidden; /* Garante que nada escape do layout principal */
`;

const Sidebar = styled.aside`
  width: 260px;
  flex-shrink: 0;
  background: ${({ theme }) => theme.cores.sidebar};
  border-right: 1px solid ${({ theme }) => theme.cores.borda};
  display: flex;
  flex-direction: column;
  padding: 24px;
  position: fixed;
  top: 0;
  left: 0;
  bottom: 0;
  z-index: 100;
  overflow-y: auto;

  @media (max-width: 900px) {
    display: none;
  }
`;

const Branding = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  font-weight: 700;
  font-size: 20px;
  margin-bottom: 48px;
  color: ${({ theme }) => theme.cores.texto};
`;

const Logo = styled.img`
  width: 32px;
  height: 32px;
  border-radius: 8px;
  object-fit: contain;
`;

const Nav = styled.nav`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const NavItem = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;

  color: ${({ $ativo, theme }) => ($ativo ? theme.cores.azul : theme.cores.texto2)};
  background: ${({ $ativo, theme }) => ($ativo ? theme.cores.azul + "15" : "transparent")};
  border: 1px solid ${({ $ativo, theme }) => ($ativo ? theme.cores.azul + "30" : "transparent")};

  &:hover {
    color: ${({ theme }) => theme.cores.texto};
    background: ${({ theme }) => theme.cores.destaqueHover};
  }

  svg {
    font-size: 18px;
  }
`;

const NavSeparador = styled.div`
  height: 1px;
  background: ${({ theme }) => theme.cores.borda};
  margin: 16px 0;
`;

const StatusLocal = styled.div`
  padding: 12px 16px;
  background: ${({ theme }) => theme.cores.superficie2};
  border-radius: 12px;
  border: 1px solid ${({ theme }) => theme.cores.borda};
  margin-top: auto;

  .label {
    font-size: 10px;
    font-weight: 800;
    color: ${({ theme }) => theme.cores.texto2};
    text-transform: uppercase;
    margin-bottom: 8px;
    letter-spacing: 1px;
  }

  .status {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 700;
    
    &.online { color: #2ecc71; }
    &.offline { color: #f1c40f; }

    svg { font-size: 16px; }
  }

  .distancia {
    font-size: 11px;
    color: ${({ theme }) => theme.cores.texto2};
    margin-top: 4px;
    font-weight: 600;
  }
`;

const ConteudoPrincipal = styled.main`
  flex: 1;
  padding: 32px;
  display: flex;
  flex-direction: column;
  gap: 24px;
  min-width: 0; /* Permite que o flex child encolha */
  margin-left: 260px;

  @media (max-width: 900px) {
    padding: max(48px, calc(env(safe-area-inset-top, 0px) + 14px)) 16px calc(96px + env(safe-area-inset-bottom, 0px));
    margin-left: 0;
  }
`;

const Topo = styled.header`
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 24px;
  color: ${({ theme }) => theme.cores.texto};

  @media (max-width: 900px) {
    gap: 12px;
    margin-bottom: 16px;
  }

  @media (max-width: 600px) {
    flex-direction: column;
    align-items: stretch;
  }
`;

const GrupoBotoesExportar = styled.div`
  display: flex;
  gap: 8px;
`;

const BotaoExportar = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 18px;
  background: ${({ theme, $csv }) => $csv ? "rgba(46, 204, 113, 0.15)" : theme.cores.azul + "15"};
  color: ${({ theme, $csv }) => $csv ? "#2ecc71" : theme.cores.azul};
  border: 1px solid ${({ theme, $csv }) => $csv ? "rgba(46, 204, 113, 0.3)" : theme.cores.azul + "33"};
  border-radius: 12px;
  cursor: pointer;
  font-weight: 700;
  font-size: 13px;
  transition: all 0.2s;

  &:hover:not(:disabled) {
    background: ${({ theme, $csv }) => $csv ? "rgba(46, 204, 113, 0.25)" : theme.cores.azul + "25"};
    transform: translateY(-2px);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  @media (max-width: 600px) {
    flex: 1;
    justify-content: center;
  }
`;

const BuscaWrapper = styled.div`
  flex: 1;
  max-width: 400px;
  height: 44px;
  background: ${({ theme }) => theme.cores.superficie};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: ${({ theme }) => theme.raio.lg};
  padding: 0 14px;
  display: flex;
  align-items: center;
  gap: 12px;
  transition: all 0.2s;

  &:focus-within {
    border-color: ${({ theme }) => theme.cores.azul};
    box-shadow: 0 0 0 3px ${({ theme }) => theme.cores.azul}22;
  }

  @media (max-width: 600px) {
    max-width: none;
    width: 100%;
  }

  svg {
    color: ${({ theme }) => theme.cores.texto2};
    font-size: 18px;
  }

  input {
    background: transparent;
    border: 0;
    color: ${({ theme }) => theme.cores.texto};
    width: 100%;
    outline: none;
    font-size: 14px;
    &::placeholder { color: ${({ theme }) => theme.cores.texto2}88; }
  }
`;

const FiltroDataWrapper = styled.div`
  height: 44px;
  background: ${({ theme }) => theme.cores.superficie};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: ${({ theme }) => theme.raio.lg};
  padding: 0 12px;
  display: flex;
  align-items: center;
  transition: all 0.2s;

  &:focus-within {
    border-color: ${({ theme }) => theme.cores.azul};
    box-shadow: 0 0 0 3px ${({ theme }) => theme.cores.azul}22;
  }

  @media (max-width: 600px) {
    width: 100%;
  }

  input {
    background: transparent;
    border: 0;
    color: ${({ theme }) => theme.cores.texto};
    outline: none;
    font-size: 14px;
    flex: 1;

    &::-webkit-calendar-picker-indicator {
      filter: ${({ theme }) => theme.nome === "dark" ? "invert(1)" : "none"};
      cursor: pointer;
    }
  }

  span {
    font-size: 11px;
    font-weight: 800;
    color: ${({ theme }) => theme.cores.texto2};
    text-transform: uppercase;
    margin-right: 8px;
    user-select: none;
    letter-spacing: 0.5px;
  }
`;

const SeletorAcordeaoWrapper = styled.div`
  min-width: 240px;
  @media (max-width: 600px) {
    min-width: 0;
    width: 100%;
  }
`;


const ResumoHeader = styled.div`
  padding: 24px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid ${({ theme }) => theme.cores.borda};

  .resumo-info {
    h3 {
      font-size: 16px;
      font-weight: 700;
      color: ${({ theme }) => theme.cores.texto};
      margin: 0 0 4px;
    }
    p {
      font-size: 13px;
      color: ${({ theme }) => theme.cores.texto2};
      strong { color: var(--cor-primaria, #2f81f7); }
    }
  }

  @media (max-width: 768px) {
    flex-direction: column;
    align-items: flex-start;
    gap: 16px;
    
    button { width: 100%; }
  }
`;

const ResumoCards = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 16px;
  width: 100%;

  @media (max-width: 600px) {
    grid-template-columns: 1fr;
  }
`;

const Card = styled.div`
  background: ${({ theme }) => theme.cores.card};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 12px;
  padding: 20px 24px;
  min-width: 180px;
  box-shadow: ${({ theme }) => theme.sombra.suave};

  @media (max-width: 600px) {
    min-width: 0;
    width: 100%;
  }
`;

const LabelCard = styled.div`
  font-size: 13px;
  color: ${({ theme }) => theme.cores.texto2};
  font-weight: 600;
  margin-bottom: 8px;
`;

const ValorCard = styled.div`
  font-size: 24px;
  font-weight: 700;
  color: ${({ theme }) => theme.cores.texto};
`;

const TabelaContainer = styled.div`
  background: ${({ theme }) => theme.cores.superficie};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 12px;
  overflow-x: auto;
  width: 100%; /* Garante que a div não estoure o pai */
  box-shadow: ${({ theme }) => theme.sombra.suave};
  
  &::-webkit-scrollbar {
    height: 6px;
  }
  &::-webkit-scrollbar-thumb {
    background: ${({ theme }) => theme.cores.borda};
    border-radius: 10px;
  }
`;

const TabelaStyled = styled.table`
  width: 100%;
  border-collapse: collapse;
  text-align: left;
  min-width: 900px;

  th, td {
    padding: 14px 16px;
    font-size: 14px;
    border-bottom: 1px solid ${({ theme }) => theme.cores.borda};
    color: ${({ theme }) => theme.cores.texto};
  }

  th {
    background: ${({ theme }) => theme.cores.tabelaHeader};
    color: ${({ theme }) => theme.cores.texto2};
    font-weight: 600;
    text-transform: uppercase;
    font-size: 11px;
    letter-spacing: 0.5px;
  }

  tr.row-alerta {
    background: rgba(235, 77, 75, 0.06);
  }

  input[type="checkbox"] {
    width: 16px;
    height: 16px;
    accent-color: var(--cor-primaria, #2f81f7);
    cursor: pointer;
  }
`;

const LocalInfo = styled.div`
display: flex;
align-items: center;
gap: 8px;

  .pin-ok { color: #2ecc71; }
  .pin-alerta { color: #f1c40f; }
  .icon-alerta { color: #f1c40f; font-size: 16px; }
`;

const Botao = styled.button`
height: 44px;
padding: 0 20px;
background: var(--cor-primaria, #2f81f7);
color: #fff;
border: 0;
border-radius: 8px;
font-weight: 600;
display: flex;
align-items: center;
gap: 10px;
cursor: pointer;
transition: filter 0.2s;

  &:hover {
  filter: brightness(1.2);
}
`;

const BotaoGhost = styled.button`
  height: 44px;
  padding: 0 20px;
  background: transparent;
  color: ${({ theme }) => theme.cores.texto};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 8px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    background: ${({ theme }) => theme.cores.destaqueHover};
    border-color: var(--cor-primaria, #2f81f7);
    color: ${({ theme }) => theme.cores.texto};
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

const TituloSecao = styled.h2`
font-size: 20px;
font-weight: 700;
margin: 0;
color: ${({ theme }) => theme.cores.texto};
`;

const PainelConfig = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(400px, 1fr));
  gap: 24px;
  align-items: start;

  @media (max-width: 900px) {
    grid-template-columns: 1fr;
  }

  @media (max-width: 600px) {
    gap: 16px;
  }
`;

const ConfigBox = styled.div`
  background: ${({ theme }) => theme.cores.card};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 12px;
  padding: 24px;
  box-shadow: ${({ theme }) => theme.sombra.suave};

  @media (max-width: 600px) {
    padding: 20px 16px;
  }

  h4 {
    margin: 0 0 8px;
    font-size: 16px;
    color: ${({ theme }) => theme.cores.texto};
  }

  p {
    font-size: 13px;
    color: ${({ theme }) => theme.cores.texto2};
    margin: 0 0 20px;
  }

  .input-row {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;

    @media (max-width: 480px) {
      gap: 8px;
      
      input {
        width: 100%;
        flex: none;
      }
    }

    input {
      background: ${({ theme }) => theme.cores.inputFundo};
      border: 1px solid ${({ theme }) => theme.cores.inputBorda};
      border-radius: 8px;
      height: 44px;
      padding: 0 16px;
      color: ${({ theme }) => theme.cores.texto};
      outline: none;
      flex: 1;
      
      &:focus {
        border-color: var(--cor-primaria, #2f81f7);
      }
    }

    span {
      color: ${({ theme }) => theme.cores.texto2};
      font-size: 14px;
      font-weight: 600;
      white-space: nowrap;
    }
  }

  .input-group {
    display: flex;
    flex-direction: column;
    gap: 6px;

    label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      color: ${({ theme }) => theme.cores.texto2};
      margin-bottom: 0;
    }

    input, textarea {
      background: ${({ theme }) => theme.cores.inputFundo};
      border: 1px solid ${({ theme }) => theme.cores.inputBorda};
      border-radius: 8px;
      height: 44px;
      padding: 0 16px;
      color: ${({ theme }) => theme.cores.texto};
      outline: none;
      width: 100%;
      transition: all 0.2s;
      
      &:focus {
        border-color: var(--cor-primaria, #2f81f7);
        background: rgba(47, 129, 247, 0.05);
      }
    }
  }

  .input-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;

    @media (max-width: 480px) {
      grid-template-columns: 1fr;
    }
  }
  @keyframes fadeIn {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }
`;

const AvisoInfo = styled.div`
padding: 20px;
background: rgba(47, 129, 247, 0.1);
border-radius: 8px;
color: var(--cor-primaria, #2f81f7);
`;

const AvisoErro = styled.div`
padding: 20px;
background: rgba(235, 77, 75, 0.1);
border-radius: 8px;
color: #eb4d4b;
`;

const ToastSucesso = styled.div`
position: fixed;
bottom: 32px;
right: 32px;
background: #2ecc71;
color: #fff;
padding: 12px 24px;
border-radius: 8px;
font-weight: 600;
font-size: 14px;
box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
animation: slideIn 0.3s ease-out;

@keyframes slideIn {
    from { transform: translateX(100%); opacity: 0; }
    to { transform: translateX(0); opacity: 1; }
}
`;
const StatusBadge = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  background: ${({ $ativo, $justificado }) =>
    $ativo ? "rgba(46, 204, 113, 0.1)" :
      $justificado ? "rgba(241, 196, 15, 0.15)" :
        "rgba(235, 77, 75, 0.1)"};
  color: ${({ $ativo, $justificado }) =>
    $ativo ? "#2ecc71" :
      $justificado ? "#f1c40f" :
        "#eb4d4b"};
  border: 1px solid ${({ $ativo, $justificado }) =>
    $ativo ? "rgba(46, 204, 113, 0.2)" :
      $justificado ? "rgba(241, 196, 15, 0.2)" :
        "rgba(235, 77, 75, 0.2)"};

  svg {
    font-size: 14px;
    &.spin {
      animation: spin 2s linear infinite;
    }
  }

  @keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
`;

const BotaoAcao = styled.button`
  background: transparent;
  color: ${({ $danger }) => $danger ? "#eb4d4b" : "#8d8d99"};
  border: 1px solid ${({ $danger }) => $danger ? "rgba(235, 77, 75, 0.2)" : "rgba(255, 255, 255, 0.1)"};
  padding: 6px 12px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    color: #fff;
    border-color: ${({ $danger }) => $danger ? "#eb4d4b" : "var(--cor-primaria, #2f81f7)"};
    background: ${({ $danger }) => $danger ? "rgba(235, 77, 75, 0.1)" : "rgba(47, 129, 247, 0.1)"};
  }
`;

const BtnVerMapa = styled.button`
  background: rgba(47, 129, 247, 0.1);
  border: 1px solid rgba(47, 129, 247, 0.2);
  color: var(--cor-primaria, #2f81f7);
  padding: 4px 8px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s;
  margin-left: auto;

  &:hover {
    background: var(--cor-primaria, #2f81f7);
    color: #fff;
  }
`;

const AtalhosMobile = styled.div`
  display: none;
  gap: 12px;
  margin-bottom: 24px;
  width: 100%;

  @media (max-width: 900px) {
    display: flex;
  }
`;

const AtalhoBtn = styled.button`
  flex: 1;
  height: 48px;
  background: ${({ theme }) => theme.cores.card};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 12px;
  color: ${({ theme }) => theme.cores.texto};
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  transition: all 0.2s;

  &:active {
    transform: scale(0.98);
    background: ${({ theme }) => theme.cores.destaqueHover};
  }

  svg {
    color: var(--cor-primaria, #2f81f7);
  }
`;

const StatusLocalMobile = styled.div`
  display: none;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  border-radius: 12px;
  background: ${({ theme }) => theme.cores.superficie};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  font-size: 13px;
  font-weight: 700;
  margin-bottom: 8px;

  .location-info {
    display: flex;
    align-items: center;
    gap: 8px;
    
    &.online { color: #2ecc71; }
    &.offline { color: #f1c40f; }

    strong { 
      font-size: 11px;
      opacity: 0.7;
      margin-left: 4px;
    }
  }

  .logout-btn {
    background: rgba(235, 77, 75, 0.1);
    border: 1px solid rgba(235, 77, 75, 0.2);
    color: #eb4d4b;
    padding: 6px 12px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.2s;

    &:active {
      transform: scale(0.95);
      background: rgba(235, 77, 75, 0.2);
    }
  }

  &.online .location-info { color: #2ecc71; }
  &.offline .location-info { color: #f1c40f; }

  @media (max-width: 900px) {
    display: flex;
  }
`;

const BtnAcao = styled.button`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid ${props => props.$perigoso ? 'rgba(235, 77, 75, 0.2)' : 'rgba(255, 255, 255, 0.1)'};
  background: ${props => props.$perigoso ? 'rgba(235, 77, 75, 0.1)' : 'rgba(255, 255, 255, 0.05)'};
  color: ${props => props.$perigoso ? '#eb4d4b' : '#8d8d99'};
  cursor: pointer;
  transition: all 0.2s;
  font-size: 13px;

  &:hover {
    background: ${props => props.$perigoso ? '#eb4d4b' : 'rgba(255, 255, 255, 0.1)'};
    color: #fff;
  }

  svg {
    flex-shrink: 0;
  }
`;


const IconJustificado = () => (
  <FiAlertCircle size={10} style={{ color: '#f1c40f', marginLeft: '2px' }} />
);

const BtnNotificar = styled.button`
  background: #f1c40f22;
  border: 1px solid #f1c40f44;
  color: #f1c40f;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    background: #f1c40f33;
    transform: scale(1.1);
  }

  &:active {
    transform: scale(0.9);
  }
`;

const ConfigContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 20px;
  width: 100%;
  padding-bottom: 50px;
`;

const ConfigHeaderWrapper = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 18px;
  padding: 22px 26px;
  background: ${({ theme }) => theme.cores.card};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 18px;

  .info {
    display: flex;
    flex-direction: column;
    gap: 5px;

    .tag-secao {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: var(--cor-primaria, #2f81f7);
      background: rgba(47, 129, 247, 0.1);
      padding: 4px 10px;
      border-radius: 999px;
      width: fit-content;
    }

    h2 {
      margin: 2px 0 0;
      font-size: 22px;
      font-weight: 800;
      color: ${({ theme }) => theme.cores.texto};
    }

    p {
      margin: 0;
      font-size: 13px;
      color: ${({ theme }) => theme.cores.texto2};
      line-height: 1.45;
    }
  }

  @media (max-width: 768px) {
    padding: 18px;
  }
`;

const ConfigHeaderAcoes = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;

  .status-empresa-box {
    display: flex;
    align-items: center;
    gap: 10px;
    background: ${({ theme }) => theme.cores.superficie2};
    border: 1px solid ${({ theme }) => theme.cores.borda};
    padding: 8px 14px;
    border-radius: 12px;

    .dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #2ecc71;
      box-shadow: 0 0 8px rgba(46, 204, 113, 0.5);
      flex-shrink: 0;
    }

    .empresa-info {
      display: flex;
      flex-direction: column;
      gap: 1px;

      .label-empresa {
        font-size: 9px;
        font-weight: 800;
        letter-spacing: 0.7px;
        color: ${({ theme }) => theme.cores.texto2};
      }

      strong {
        font-size: 12.5px;
        font-weight: 700;
        color: ${({ theme }) => theme.cores.texto};
      }
    }
  }
`;

const ConfigLayout = styled.div`
  display: grid;
  grid-template-columns: 270px minmax(0, 1fr);
  gap: 20px;
  align-items: start;

  @media (max-width: 980px) {
    grid-template-columns: 1fr;
  }
`;

const ConfigSidebar = styled.aside`
  background: ${({ theme }) => theme.cores.card};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 18px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  position: sticky;
  top: 20px;

  @media (max-width: 980px) {
    position: static;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  }
`;

const ConfigMenuGrupo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;

  .menu-label {
    font-size: 10px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.7px;
    color: ${({ theme }) => theme.cores.texto2};
    padding: 4px 10px 6px;
  }
`;

const ConfigMenuItem = styled.button`
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid ${({ theme, $ativo }) => ($ativo ? `${theme.cores.azul}44` : "transparent")};
  background: ${({ theme, $ativo }) => ($ativo ? `${theme.cores.azul}14` : "transparent")};
  text-align: left;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    background: ${({ theme, $ativo }) => ($ativo ? `${theme.cores.azul}1a` : theme.cores.destaqueHover)};
  }

  .menu-texto {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;

    strong {
      font-size: 13px;
      font-weight: 700;
      color: ${({ theme, $ativo }) => ($ativo ? theme.cores.azul : theme.cores.texto)};
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    span {
      font-size: 11px;
      color: ${({ theme }) => theme.cores.texto2};
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  }
`;

const ConfigMenuIcon = styled.div`
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: ${({ $cor }) => `${$cor}18`};
  color: ${({ $cor }) => $cor};
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
`;

const ConfigPainel = styled.div`
  min-width: 0;
`;

const ConfigPainelCard = styled.div`
  background: ${({ theme }) => theme.cores.card};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 18px;
  overflow: hidden;
  animation: fadeInConfig 0.2s ease-out;

  @keyframes fadeInConfig {
    from { opacity: 0; transform: translateY(4px); }
    to { opacity: 1; transform: translateY(0); }
  }
`;

const ConfigPainelTopo = styled.div`
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 20px 24px;
  border-bottom: 1px solid ${({ theme }) => theme.cores.borda};
  background: ${({ theme }) => theme.cores.superficie2};

  h3 {
    margin: 0;
    font-size: 16.5px;
    font-weight: 800;
    color: ${({ theme }) => theme.cores.texto};
  }

  p {
    margin: 3px 0 0;
    font-size: 12.5px;
    color: ${({ theme }) => theme.cores.texto2};
  }
`;

const ConfigPainelCorpo = styled.div`
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 20px;

  @media (max-width: 640px) {
    padding: 18px;
  }
`;

const ConfigGridCampos = styled.div`
  display: grid;
  grid-template-columns: repeat(${({ $cols }) => $cols || 2}, minmax(0, 1fr));
  gap: 14px;

  @media (max-width: 720px) {
    grid-template-columns: 1fr;
  }
`;

const ConfigCampo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;

  label {
    font-size: 12px;
    font-weight: 700;
    color: ${({ theme }) => theme.cores.texto2};
  }

  input {
    width: 100%;
    height: 44px;
    padding: 0 14px;
    border-radius: 12px;
    background: ${({ theme }) => theme.cores.superficie};
    border: 1px solid ${({ theme }) => theme.cores.borda};
    color: ${({ theme }) => theme.cores.texto};
    font-size: 13.5px;
    outline: none;
    transition: border-color 0.2s, box-shadow 0.2s;

    &:focus {
      border-color: ${({ theme }) => theme.cores.azul};
      box-shadow: 0 0 0 3px ${({ theme }) => theme.cores.azul}22;
    }

    &::placeholder {
      color: ${({ theme }) => theme.cores.texto2};
      opacity: 0.65;
    }
  }
`;

const MapaWrapper = styled.div`
  border-radius: 14px;
  overflow: hidden;
  border: 1px solid ${({ theme }) => theme.cores.borda};
`;

const ConfigAcoesRodape = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  flex-wrap: wrap;
  padding-top: 12px;
  border-top: 1px solid ${({ theme }) => theme.cores.borda};
`;

const CalendarioSplit = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  gap: 20px;
  align-items: start;

  @media (max-width: 1100px) {
    grid-template-columns: 1fr;
  }
`;

const SubPainelForm = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 18px;
  border-radius: 14px;
  background: ${({ theme }) => theme.cores.superficie2};
  border: 1px solid ${({ theme }) => theme.cores.borda};

  .subtitulo-form {
    margin: 0;
    font-size: 13px;
    font-weight: 800;
    color: ${({ theme }) => theme.cores.texto};
  }
`;

const ChipsTipoAusencia = styled.div`
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
`;

const ChipTipoBtn = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 13px;
  border-radius: 10px;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
  background: ${({ theme, $ativo }) => ($ativo ? theme.cores.azul : theme.cores.superficie)};
  color: ${({ theme, $ativo }) => ($ativo ? "#ffffff" : theme.cores.texto2)};
  border: 1px solid ${({ theme, $ativo }) => ($ativo ? theme.cores.azul : theme.cores.borda)};

  &:hover {
    border-color: ${({ theme }) => theme.cores.azul};
    color: ${({ theme, $ativo }) => ($ativo ? "#ffffff" : theme.cores.texto)};
  }
`;

const BtnAdicionarData = styled.button`
  width: 100%;
  height: 44px;
  border-radius: 12px;
  border: 1px dashed ${({ theme }) => theme.cores.azul};
  background: ${({ theme }) => theme.cores.azul}12;
  color: ${({ theme }) => theme.cores.azul};
  font-size: 13px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    background: ${({ theme }) => theme.cores.azul};
    color: #fff;
  }
`;

const SubPainelLista = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 18px;
  border-radius: 14px;
  background: ${({ theme }) => theme.cores.superficie2};
  border: 1px solid ${({ theme }) => theme.cores.borda};

  .lista-topo {
    display: flex;
    align-items: center;
    justify-content: space-between;

    h4 {
      margin: 0;
      font-size: 13px;
      font-weight: 800;
      color: ${({ theme }) => theme.cores.texto};
    }

    .pill-count {
      font-size: 11px;
      font-weight: 800;
      padding: 2px 9px;
      border-radius: 999px;
      background: ${({ theme }) => theme.cores.azul}18;
      color: ${({ theme }) => theme.cores.azul};
    }
  }
`;

const ListaDatasScroll = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 360px;
  overflow-y: auto;
  padding-right: 4px;
`;

const ItemDataCard = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 13px;
  border-radius: 12px;
  background: ${({ theme }) => theme.cores.card};
  border: 1px solid ${({ theme }) => theme.cores.borda};

  .data-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .data-icone {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    background: ${({ $tipo }) =>
      $tipo === "FERIADO"
        ? "rgba(217, 119, 6, 0.14)"
        : $tipo === "FERIAS"
        ? "rgba(14, 165, 233, 0.14)"
        : $tipo === "ACORDO"
        ? "rgba(139, 92, 246, 0.16)"
        : "rgba(47, 129, 247, 0.14)"};
    color: ${({ $tipo }) =>
      $tipo === "FERIADO"
        ? "#d97706"
        : $tipo === "FERIAS"
        ? "#0ea5e9"
        : $tipo === "ACORDO"
        ? "#8b5cf6"
        : "#2f81f7"};
  }

  .data-textos {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;

    strong {
      font-size: 13px;
      font-weight: 700;
      color: ${({ theme }) => theme.cores.texto};
    }

    span {
      font-size: 11.5px;
      color: ${({ theme }) => theme.cores.texto2};
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  }

  .btn-del {
    background: transparent;
    border: 0;
    padding: 7px;
    border-radius: 8px;
    color: ${({ theme }) => theme.cores.perigo};
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.15s;

    &:hover {
      background: rgba(235, 77, 75, 0.12);
    }
  }
`;

const VazioDatas = styled.div`
  padding: 36px 16px;
  border-radius: 12px;
  border: 1px dashed ${({ theme }) => theme.cores.borda};
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  color: ${({ theme }) => theme.cores.texto2};
  text-align: center;

  svg { opacity: 0.45; }
  p { margin: 0; font-size: 12.5px; }
`;

const AcaoCardsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 14px;
`;

const CardAcaoConfig = styled.button`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 20px;
  border-radius: 14px;
  background: ${({ theme }) => theme.cores.superficie2};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  text-align: left;
  cursor: pointer;
  transition: all 0.2s ease;

  .card-icone {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 4px;
  }

  strong {
    font-size: 14.5px;
    font-weight: 800;
    color: ${({ theme }) => theme.cores.texto};
  }

  span {
    font-size: 12.5px;
    line-height: 1.45;
    color: ${({ theme }) => theme.cores.texto2};
  }

  &:hover:not(:disabled) {
    border-color: ${({ theme }) => theme.cores.azul};
    transform: translateY(-2px);
    box-shadow: ${({ theme }) => theme.sombra.suave};
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const ZonaSessao = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 14px;
  padding: 18px 20px;
  border-radius: 14px;
  background: rgba(235, 77, 75, 0.06);
  border: 1px solid rgba(235, 77, 75, 0.22);

  div {
    display: flex;
    flex-direction: column;
    gap: 2px;

    strong {
      font-size: 14px;
      font-weight: 800;
      color: #eb4d4b;
    }

    span {
      font-size: 12.5px;
      color: ${({ theme }) => theme.cores.texto2};
    }
  }
`;

const BtnSairSessao = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 16px;
  border-radius: 10px;
  border: 1px solid rgba(235, 77, 75, 0.35);
  background: rgba(235, 77, 75, 0.12);
  color: #eb4d4b;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    background: #eb4d4b;
    color: #fff;
    border-color: #eb4d4b;
  }
`;

const IconeBox = styled.div`
  width: 44px;
  height: 44px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
`;

const CardOpcaoRegime = styled.div`
  padding: 18px;
  border-radius: 14px;
  cursor: pointer;
  border: 2px solid ${({ theme, $ativo }) => ($ativo ? "var(--cor-primaria, #2f81f7)" : theme.cores.borda)};
  background: ${({ theme, $ativo }) => ($ativo ? (theme.nome === "dark" ? "rgba(47, 129, 247, 0.12)" : "rgba(47, 129, 247, 0.06)") : theme.cores.superficie2)};
  transition: all 0.2s ease;

  .regime-topo {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 6px;
  }

  strong {
    color: ${({ theme }) => theme.cores.texto};
    font-size: 14px;
    font-weight: 700;
  }

  p {
    margin: 6px 0 0;
    font-size: 12.5px;
    color: ${({ theme }) => theme.cores.texto2};
    line-height: 1.5;
  }

  .badge-ativo {
    font-size: 10px;
    background: var(--cor-primaria, #2f81f7);
    color: #ffffff;
    padding: 3px 9px;
    border-radius: 999px;
    font-weight: 800;
    flex-shrink: 0;
  }

  &:hover {
    border-color: var(--cor-primaria, #2f81f7);
    transform: translateY(-1px);
  }
`;

const ConfigToggleCard = styled.div`
  margin-top: 18px;
  padding: 18px 20px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  background: ${({ theme }) => theme.cores.superficie2};
  border: 1px solid ${({ theme, $ativo }) =>
    $ativo ? "rgba(34, 197, 94, 0.35)" : theme.cores.borda};
  transition: border-color 0.2s ease, background 0.2s ease;

  .toggle-info {
    flex: 1;
    min-width: 0;
  }

  .toggle-topo {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 6px;

    strong {
      color: ${({ theme }) => theme.cores.texto};
      font-size: 14px;
      font-weight: 700;
    }
  }

  p {
    margin: 0;
    font-size: 12.5px;
    color: ${({ theme }) => theme.cores.texto2};
    line-height: 1.5;

    strong {
      color: ${({ theme }) => theme.cores.texto};
      font-weight: 600;
    }
  }

  @media (max-width: 640px) {
    flex-direction: column;
    align-items: flex-start;
  }
`;

const ToggleStatusBadge = styled.span`
  font-size: 10.5px;
  font-weight: 800;
  padding: 3px 9px;
  border-radius: 999px;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  background: ${({ $ativo }) =>
    $ativo ? "rgba(34, 197, 94, 0.14)" : "rgba(148, 163, 184, 0.16)"};
  color: ${({ $ativo, theme }) =>
    $ativo ? "#16a34a" : theme.cores.texto2};
  border: 1px solid ${({ $ativo, theme }) =>
    $ativo ? "rgba(34, 197, 94, 0.32)" : theme.cores.borda};
`;

const ToggleSwitchBtn = styled.button`
  position: relative;
  width: 52px;
  height: 30px;
  border-radius: 999px;
  border: 1px solid ${({ $ativo, theme }) =>
    $ativo ? "#16a34a" : theme.cores.borda};
  background: ${({ $ativo, theme }) =>
    $ativo ? "#22c55e" : (theme.nome === "dark" ? "rgba(255,255,255,0.1)" : "#cbd5e1")};
  padding: 0;
  cursor: pointer;
  flex-shrink: 0;
  transition: all 0.2s ease;

  .thumb {
    position: absolute;
    top: 3px;
    left: ${({ $ativo }) => ($ativo ? "25px" : "3px")};
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22);
    transition: left 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  }

  &:disabled {
    opacity: 0.6;
    cursor: wait;
  }
`;

const ConfigJornadaCard = styled.div`
  margin-top: 16px;
  padding: 20px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  background: ${({ theme }) => theme.cores.superficie2};
  border: 1px solid ${({ theme, $ativo }) =>
    $ativo ? "rgba(34, 197, 94, 0.4)" : theme.cores.borda};
  transition: border-color 0.2s ease, background 0.2s ease;

  .jornada-info {
    flex: 1;
    min-width: 0;
  }

  .toggle-topo {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 6px;

    strong {
      color: ${({ theme }) => theme.cores.texto};
      font-size: 14px;
      font-weight: 700;
    }
  }

  p {
    margin: 0;
    font-size: 12.5px;
    color: ${({ theme }) => theme.cores.texto2};
    line-height: 1.55;

    strong {
      color: ${({ theme }) => theme.cores.texto};
      font-weight: 600;
    }
  }

  .jornada-meta {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px dashed ${({ theme }) => theme.cores.borda};
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    font-size: 11.5px;
    color: ${({ theme }) => theme.cores.texto2};

    strong {
      color: ${({ theme }) => theme.cores.texto};
    }
  }

  .jornada-acoes {
    flex-shrink: 0;
    display: flex;
    align-items: center;
  }

  @media (max-width: 760px) {
    flex-direction: column;
    align-items: flex-start;

    .jornada-acoes {
      width: 100%;

      button {
        width: 100%;
        justify-content: center;
      }
    }
  }
`;

const BtnAtivarJornada = styled.button`
  height: 42px;
  padding: 0 18px;
  border-radius: 11px;
  border: 0;
  background: var(--cor-primaria, #2f81f7);
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  white-space: nowrap;
  transition: filter 0.2s ease, transform 0.15s ease;

  &:hover:not(:disabled) {
    filter: brightness(1.08);
    transform: translateY(-1px);
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
`;

const BtnDesativarJornada = styled.button`
  height: 42px;
  padding: 0 16px;
  border-radius: 11px;
  border: 1px solid rgba(235, 77, 75, 0.4);
  background: rgba(235, 77, 75, 0.12);
  color: #eb4d4b;
  font-size: 13px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.2s ease;

  &:hover:not(:disabled) {
    background: #eb4d4b;
    color: #ffffff;
    border-color: #eb4d4b;
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
`;

const BtnJornadaBloqueado = styled.button`
  height: 40px;
  padding: 0 14px;
  border-radius: 11px;
  border: 1px solid ${({ theme }) => theme.cores.borda};
  background: ${({ theme }) => theme.cores.superficie};
  color: ${({ theme }) => theme.cores.texto2};
  font-size: 12px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
  opacity: 0.75;
  cursor: not-allowed;
`;

const ModalCodigoOverlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 10050;
  background: rgba(0, 0, 0, 0.65);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
`;

const ModalCodigoBox = styled.div`
  width: 100%;
  max-width: 420px;
  background: ${({ theme }) => theme.cores.card};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: 18px;
  padding: 24px;
  box-shadow: ${({ theme }) => theme.sombra.forte};

  .modal-topo {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    margin-bottom: 18px;

    .icone-alerta {
      width: 42px;
      height: 42px;
      border-radius: 12px;
      background: rgba(235, 77, 75, 0.14);
      color: #eb4d4b;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .icone-sucesso {
      width: 42px;
      height: 42px;
      border-radius: 12px;
      background: rgba(47, 129, 247, 0.14);
      color: var(--cor-primaria, #2f81f7);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    h3 {
      margin: 0 0 4px;
      font-size: 16px;
      font-weight: 800;
      color: ${({ theme }) => theme.cores.texto};
    }

    p {
      margin: 0;
      font-size: 12.5px;
      color: ${({ theme }) => theme.cores.texto2};
      line-height: 1.45;
    }
  }

  form {
    display: flex;
    flex-direction: column;
    gap: 10px;

    label {
      font-size: 12px;
      font-weight: 700;
      color: ${({ theme }) => theme.cores.texto2};
    }

    input {
      height: 44px;
      padding: 0 14px;
      border-radius: 10px;
      border: 1px solid ${({ theme }) => theme.cores.borda};
      background: ${({ theme }) => theme.cores.superficie2};
      color: ${({ theme }) => theme.cores.texto};
      font-size: 15px;
      font-weight: 700;
      letter-spacing: 3px;
      outline: none;

      &:focus {
        border-color: var(--cor-primaria, #2f81f7);
      }
    }

    .erro-msg {
      font-size: 12px;
      font-weight: 600;
      color: #eb4d4b;
    }

    .atalhos-data {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;

      button {
        flex: 1;
        height: 34px;
        padding: 0 10px;
        border-radius: 8px;
        border: 1px solid ${({ theme }) => theme.cores.borda};
        background: ${({ theme }) => theme.cores.superficie2};
        color: ${({ theme }) => theme.cores.texto};
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.15s ease;

        &:hover {
          border-color: var(--cor-primaria, #2f81f7);
          color: var(--cor-primaria, #2f81f7);
        }
      }
    }

    .aviso-trava {
      font-size: 11.5px;
      color: ${({ theme }) => theme.cores.texto2};
      line-height: 1.45;
      padding: 10px 12px;
      border-radius: 10px;
      background: ${({ theme }) => theme.cores.superficie2};
      border: 1px dashed ${({ theme }) => theme.cores.borda};
    }
  }

  .modal-acoes {
    margin-top: 12px;
    display: flex;
    justify-content: flex-end;
    gap: 10px;

    button {
      height: 40px;
      padding: 0 16px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.2s;
    }

    .btn-cancelar {
      background: ${({ theme }) => theme.cores.superficie2};
      color: ${({ theme }) => theme.cores.texto2};
      border: 1px solid ${({ theme }) => theme.cores.borda};

      &:hover:not(:disabled) {
        color: ${({ theme }) => theme.cores.texto};
      }
    }

    .btn-ativar-confirm {
      background: var(--cor-primaria, #2f81f7);
      color: #ffffff;
      border: 0;

      &:hover:not(:disabled) {
        filter: brightness(1.08);
      }

      &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
    }

    .btn-confirmar {
      background: #eb4d4b;
      color: #ffffff;
      border: 0;

      &:hover:not(:disabled) {
        filter: brightness(1.08);
      }

      &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
    }
  }
`;
