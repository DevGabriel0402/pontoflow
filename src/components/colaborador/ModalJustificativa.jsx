import React from "react";
import styled, { keyframes } from "styled-components";
import { FiX, FiSend, FiClock } from "react-icons/fi";
import { collection, addDoc, serverTimestamp, doc, updateDoc } from "firebase/firestore";
import { db } from "../../services/firebase";
import { useAuth } from "../../contexts/AuthContexto";
import { useConfig } from "../../contexts/ConfigContexto";
import { useSaldoBancoHoras } from "../../hooks/useSaldoBancoHoras";
import { formatarDuracao, formatarSaldo, horaParaMin } from "../../utils/pontoUtils";
import SeletorAcordeao from "../SeletorAcordeao";
import { toast } from "react-hot-toast";
import { format } from "date-fns";

const TIPOS = [
    { value: "ENTRADA", label: "Entrada" },
    { value: "SAIDA", label: "Saída" },
    { value: "ABONO_FALTA", label: "Abono de Falta (Dia Inteiro)" },
    { value: "FOLGA_COMPENSATORIA", label: "Folga Compensatória" },
];

export const MOTIVOS_JUSTIFICATIVA = [
    { value: "ESQUECI_PONTO", label: "Esqueci de bater o ponto" },
    { value: "FOLGA_COMPENSATORIA", label: "Folga compensatória" },
    { value: "FERIADO", label: "Feriado" },
    { value: "RECESSO", label: "Recesso" },
    { value: "PROBLEMAS_TECNICOS", label: "Problemas lógicos e técnicos" },
    { value: "EMERGENCIA_FORCA_MAIOR", label: "Emergência ou Força maior" },
    { value: "ASSEMBLEIA", label: "Assembleia" },
    { value: "ATESTADO_MEDICO", label: "Atestado médico/odontológico" },
    { value: "PARALISACAO", label: "Paralização" },
    { value: "FORMACAO", label: "Formação" },
    { value: "LICENCA_GALA", label: "Licença Gala (casamento)" },
    { value: "LICENCA_PATERNIDADE_MATERNIDADE", label: "Licença Paternidade/Maternidade" },
    { value: "LICENCA_LUTO", label: "Licença Luto" },
    { value: "CONVOCACAO_JUDICIAL_ELEITORAL", label: "Convocação Judicial ou Eleitoral" },
    { value: "DOACAO_SANGUE", label: "Doação de Sangue" },

    { value: "OUTROS", label: "Outros" }
];

export default function ModalJustificativa({ aberto, onFechar, editandoObj = null }) {
    const { usuario, perfil } = useAuth();
    const { config } = useConfig();
    const { saldoMinutos, saldoDias } = useSaldoBancoHoras(usuario?.uid, perfil);
    const permitirFolgaCompensatoria = config?.regras?.permitirFolgaCompensatoria !== false;

    const tiposFiltrados = React.useMemo(() => {
        const ativos = config?.regras?.pontosAtivos || ['entrada', 'saida'];
        return TIPOS.filter(t => {
            if (t.value === "FOLGA_COMPENSATORIA") return permitirFolgaCompensatoria;
            if (t.value === "ABONO_FALTA") return true;
            if (t.value === "ENTRADA") return ativos.includes('entrada');
            if (t.value === "SAIDA") return ativos.includes('saida');
            if (t.value === "INICIO_INTERVALO" || t.value === "FIM_INTERVALO") return false;
            return true;
        });
    }, [config?.regras?.pontosAtivos, permitirFolgaCompensatoria]);

    const motivosFiltrados = React.useMemo(() => {
        if (permitirFolgaCompensatoria) return MOTIVOS_JUSTIFICATIVA;
        return MOTIVOS_JUSTIFICATIVA.filter(m => m.value !== "FOLGA_COMPENSATORIA");
    }, [permitirFolgaCompensatoria]);

    const [tipo, setTipo] = React.useState("ENTRADA");
    const [motivo, setMotivo] = React.useState("ESQUECI_PONTO");
    const [dataHora, setDataHora] = React.useState("");
    const [horasFolga, setHorasFolga] = React.useState("");
    const [minutosFolgaCampo, setMinutosFolgaCampo] = React.useState("00");
    const [texto, setTexto] = React.useState("");
    const [enviando, setEnviando] = React.useState(false);

    // Calcula minutos de um dia de jornada do colaborador (para o botão rápido "Dia Inteiro")
    const jornadaDiaMinutos = React.useMemo(() => {
        if (perfil?.jornadas?.segunda?.ativo && perfil.jornadas.segunda.entrada && perfil.jornadas.segunda.saida) {
            const ini = horaParaMin(perfil.jornadas.segunda.entrada);
            const fim = horaParaMin(perfil.jornadas.segunda.saida);
            if (ini !== null && fim !== null && fim > ini) return fim - ini;
        }
        if (perfil?.jornada?.entrada && perfil?.jornada?.saida) {
            const ini = horaParaMin(perfil.jornada.entrada);
            const fim = horaParaMin(perfil.jornada.saida);
            if (ini !== null && fim !== null && fim > ini) return fim - ini;
        }
        const carga = Number(perfil?.cargaHorariaSemanal || 44);
        if (carga >= 44) return 540;
        if (carga >= 40) return 480;
        if (carga >= 30) return 340;
        return 480;
    }, [perfil]);

    const ehModoFolga = tipo === "FOLGA_COMPENSATORIA" || motivo === "FOLGA_COMPENSATORIA";
    const saldoDisponivel = Math.max(0, Math.floor(saldoMinutos || 0));
    const minutosSolicitadosFolga = (parseInt(horasFolga, 10) || 0) * 60 + (parseInt(minutosFolgaCampo, 10) || 0);
    const semSaldoParaFolga = saldoDisponivel <= 0;
    const excedeuLimiteSaldo = ehModoFolga && !semSaldoParaFolga && minutosSolicitadosFolga > saldoDisponivel;

    // Pre-fill datetime with now when modal opens
    React.useEffect(() => {
        if (aberto) {
            if (editandoObj) {
                const isFolga = editandoObj.tipo === "FOLGA_COMPENSATORIA" || editandoObj.motivo === "FOLGA_COMPENSATORIA";
                setTipo(isFolga ? "FOLGA_COMPENSATORIA" : (editandoObj.tipo || "ENTRADA"));
                setDataHora(editandoObj.dataHoraSolicitada || format(new Date(), "yyyy-MM-dd'T'HH:mm"));
                setTexto(editandoObj.justificativa || "");
                setMotivo(isFolga ? "FOLGA_COMPENSATORIA" : (editandoObj.motivo || "ESQUECI_PONTO"));
                const minInicial = typeof editandoObj.minutosFolga === "number"
                    ? editandoObj.minutosFolga
                    : Math.min(jornadaDiaMinutos, Math.max(0, Math.floor(saldoMinutos || 0)));
                setHorasFolga(String(Math.floor(minInicial / 60)));
                setMinutosFolgaCampo(String(minInicial % 60).padStart(2, "0"));
            } else {
                const now = new Date();
                now.setSeconds(0, 0);
                setDataHora(format(now, "yyyy-MM-dd'T'HH:mm"));
                setTexto("");
                setTipo("ENTRADA");
                setMotivo("ESQUECI_PONTO");
                const minPadrao = Math.min(jornadaDiaMinutos, Math.max(0, Math.floor(saldoMinutos || 0)));
                setHorasFolga(String(Math.floor(minPadrao / 60)));
                setMinutosFolgaCampo(String(minPadrao % 60).padStart(2, "0"));
            }
        }
    }, [aberto, editandoObj, jornadaDiaMinutos, saldoMinutos]);

    const handleEnviar = async () => {
        if (!texto.trim() || texto.trim().length < 10) {
            toast.error("Descreva o motivo com pelo menos 10 caracteres.");
            return;
        }
        if (ehModoFolga) {
            if (!permitirFolgaCompensatoria) {
                toast.error("A solicitação de folga compensatória está desativada nas configurações da empresa.");
                return;
            }
            if (semSaldoParaFolga) {
                toast.error("Saldo insuficiente no Banco de Horas para solicitar folga compensatória.");
                return;
            }
            if (!dataHora) {
                toast.error("Informe a data da folga compensatória.");
                return;
            }
            if (minutosSolicitadosFolga <= 0) {
                toast.error("Informe a quantidade de horas/minutos para a folga compensatória.");
                return;
            }
            if (minutosSolicitadosFolga > saldoDisponivel) {
                toast.error(`Você pode solicitar no máximo ${formatarDuracao(saldoDisponivel)} (seu saldo disponível).`);
                return;
            }
        } else if (tipo !== "ABONO_FALTA" && !dataHora) {
            toast.error("Informe a data e horário do ponto esquecido.");
            return;
        } else if (tipo === "ABONO_FALTA" && !dataHora) {
            toast.error("Informe a data da falta a ser abonada.");
            return;
        }

        setEnviando(true);
        try {
            const dataSolicitadaFinal = ehModoFolga && dataHora.length === 10
                ? `${dataHora}T12:00`
                : dataHora;

            const payload = {
                userId: usuario.uid,
                userName: perfil?.nome || usuario.email,
                companyId: perfil?.companyId || null,
                tipo: ehModoFolga ? "ABONO_FALTA" : tipo,
                dataHoraSolicitada: dataSolicitadaFinal,
                justificativa: texto.trim(),
                motivo: ehModoFolga ? "FOLGA_COMPENSATORIA" : motivo,
                ...(ehModoFolga ? { minutosFolga: minutosSolicitadosFolga } : {}),
                status: "pendente",
                criadoEm: (editandoObj && editandoObj.criadoEm) ? editandoObj.criadoEm : serverTimestamp(),
                editadoEm: (editandoObj && editandoObj.id) ? serverTimestamp() : null,
                avaliadoPor: null,
                avaliadoEm: null,
                motivoRejeicao: null,
            };

            if (editandoObj && editandoObj.id) {
                await updateDoc(doc(db, "justificativas", editandoObj.id), payload);
                toast.success("Solicitação atualizada com sucesso!");
            } else {
                await addDoc(collection(db, "justificativas"), payload);
                toast.success(
                    ehModoFolga
                        ? "Solicitação de Folga Compensatória enviada! Aguarde a aprovação do administrador."
                        : "Justificativa enviada! Aguarde a aprovação do administrador."
                );
            }
            onFechar();
        } catch (e) {
            console.error(e);
            toast.error("Erro ao enviar. Tente novamente.");
        } finally {
            setEnviando(false);
        }
    };

    if (!aberto) return null;

    return (
        <Overlay>
            <Modal>
                <Header>
                    <Titulo>
                        <FiClock size={18} />
                        {editandoObj && editandoObj.id
                            ? "Editar Solicitação"
                            : ehModoFolga
                                ? "Solicitar Folga Compensatória"
                                : "Justificar Ponto Esquecido"}
                    </Titulo>
                    <BtnFechar onClick={onFechar}><FiX size={20} /></BtnFechar>
                </Header>

                <Corpo>
                    <Label>Tipo de solicitação</Label>
                    <ChipsRow>
                        {tiposFiltrados.map(t => (
                            <Chip
                                key={t.value}
                                $ativo={tipo === t.value}
                                onClick={() => {
                                    setTipo(t.value);
                                    if (t.value === "FOLGA_COMPENSATORIA") {
                                        setMotivo("FOLGA_COMPENSATORIA");
                                    } else if (motivo === "FOLGA_COMPENSATORIA") {
                                        setMotivo("ESQUECI_PONTO");
                                    }
                                }}
                            >
                                {t.label}
                            </Chip>
                        ))}
                    </ChipsRow>

                    {ehModoFolga ? (
                        <>
                            <ResumoSaldoBox $positivo={!semSaldoParaFolga}>
                                <div>
                                    <span className="label">Seu saldo disponível no Banco de Horas</span>
                                    <strong>
                                        {formatarSaldo(saldoMinutos || 0)}
                                        {!semSaldoParaFolga ? ` (${Math.max(0, saldoDias || 0).toFixed(1)}d)` : ""}
                                    </strong>
                                </div>
                                {!semSaldoParaFolga && (
                                    <span className="pill-limite">Limite máx: {formatarDuracao(saldoDisponivel)}</span>
                                )}
                            </ResumoSaldoBox>

                            {semSaldoParaFolga ? (
                                <AvisoErroSaldo>
                                    Você não possui saldo positivo de horas extras no momento ({formatarSaldo(saldoMinutos || 0)}).
                                    Não é possível solicitar folga compensatória com saldo negativo ou zerado.
                                </AvisoErroSaldo>
                            ) : (
                                <>
                                    <Label style={{ marginTop: 18 }}>Data da Folga Compensatória</Label>
                                    <Input
                                        type="date"
                                        value={dataHora ? dataHora.substring(0, 10) : ""}
                                        onChange={e => setDataHora(e.target.value ? `${e.target.value}T12:00` : "")}
                                    />

                                    <Label style={{ marginTop: 18 }}>Horas a compensar (máximo {formatarDuracao(saldoDisponivel)})</Label>
                                    <GradeHorasExtras>
                                        <div>
                                            <SubLabelInput>Horas</SubLabelInput>
                                            <Input
                                                type="number"
                                                min="0"
                                                max={Math.floor(saldoDisponivel / 60)}
                                                placeholder="0"
                                                value={horasFolga}
                                                onChange={e => setHorasFolga(e.target.value)}
                                            />
                                        </div>
                                        <div>
                                            <SubLabelInput>Minutos</SubLabelInput>
                                            <Input
                                                type="number"
                                                min="0"
                                                max="59"
                                                placeholder="00"
                                                value={minutosFolgaCampo}
                                                onChange={e => setMinutosFolgaCampo(e.target.value)}
                                            />
                                        </div>
                                    </GradeHorasExtras>

                                    <AtalhosSaldoRow>
                                        {saldoDisponivel >= jornadaDiaMinutos && (
                                            <BtnAtalhoSaldo
                                                type="button"
                                                onClick={() => {
                                                    setHorasFolga(String(Math.floor(jornadaDiaMinutos / 60)));
                                                    setMinutosFolgaCampo(String(jornadaDiaMinutos % 60).padStart(2, "0"));
                                                }}
                                            >
                                                1 Dia Inteiro ({formatarDuracao(jornadaDiaMinutos)})
                                            </BtnAtalhoSaldo>
                                        )}
                                        <BtnAtalhoSaldo
                                            type="button"
                                            onClick={() => {
                                                setHorasFolga(String(Math.floor(saldoDisponivel / 60)));
                                                setMinutosFolgaCampo(String(saldoDisponivel % 60).padStart(2, "0"));
                                            }}
                                        >
                                            Usar todo saldo ({formatarDuracao(saldoDisponivel)})
                                        </BtnAtalhoSaldo>
                                    </AtalhosSaldoRow>

                                    {excedeuLimiteSaldo ? (
                                        <AvisoErroSaldo>
                                            O tempo informado ({formatarDuracao(minutosSolicitadosFolga)}) excede seu saldo disponível de <strong>{formatarDuracao(saldoDisponivel)}</strong>. Reduza para dentro do seu limite.
                                        </AvisoErroSaldo>
                                    ) : (
                                        <AvisoDebito>
                                            Ao ser aprovada, esta <strong>Folga compensatória</strong> justificará o dia no espelho de ponto e <strong>debitará {formatarDuracao(minutosSolicitadosFolga)}</strong> do seu Banco de Horas.
                                        </AvisoDebito>
                                    )}
                                </>
                            )}
                        </>
                    ) : (
                        <>
                            <Label style={{ marginTop: 20 }}>
                                {tipo === "ABONO_FALTA"
                                    ? "Data da falta (o horário será ignorado)"
                                    : "Data e horário do ponto"}
                            </Label>
                            <Input
                                type="datetime-local"
                                value={dataHora}
                                onChange={e => setDataHora(e.target.value)}
                                max={format(new Date(), "yyyy-MM-dd'T'HH:mm")}
                            />

                            <Label style={{ marginTop: 20 }}>Motivo / Justificativa</Label>
                            <SeletorAcordeao
                                opcoes={motivosFiltrados}
                                value={motivo}
                                onChange={(novoMotivo) => {
                                    setMotivo(novoMotivo);
                                    if (novoMotivo === "FOLGA_COMPENSATORIA") {
                                        setTipo("FOLGA_COMPENSATORIA");
                                    }
                                }}
                            />
                        </>
                    )}

                    <Label style={{ marginTop: 20 }}>
                        {ehModoFolga ? "Observações sobre a folga (Obrigatório)" : "Observações Adicionais"}
                    </Label>
                    <Textarea
                        placeholder={
                            ehModoFolga
                                ? "Descreva o motivo ou detalhes da sua folga compensatória..."
                                : "Descreva mais detalhes se necessário..."
                        }
                        value={texto}
                        onChange={e => setTexto(e.target.value)}
                        maxLength={400}
                        rows={4}
                    />
                    <Contador $aviso={texto.length > 350}>{texto.length}/400</Contador>

                    <BtnEnviar
                        onClick={handleEnviar}
                        disabled={enviando || (ehModoFolga && (semSaldoParaFolga || excedeuLimiteSaldo || minutosSolicitadosFolga <= 0))}
                        style={{ marginTop: 20 }}
                    >
                        <FiSend size={16} />
                        {enviando
                            ? "Enviando..."
                            : (editandoObj && editandoObj.id)
                                ? "Atualizar Solicitação"
                                : ehModoFolga
                                    ? "Solicitar Folga Compensatória"
                                    : "Enviar Justificativa"}
                    </BtnEnviar>
                </Corpo>
            </Modal>
        </Overlay>
    );
}

/* ── Styled ─────────────────────────── */

const Overlay = styled.div`
    position: fixed;
    inset: 0;
    background: rgba(0,0,0,0.85);
    z-index: 9000;
    display: flex;
    align-items: flex-end; /* Bottom sheet on mobile */
    justify-content: center;
    backdrop-filter: blur(4px);
    animation: fadeIn 0.2s ease;
    
    @media (min-width: 600px) {
        align-items: center;
        padding: 20px;
    }

    @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
`;

const Modal = styled.div`
    background: #1c1c1e;
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: 24px 24px 0 0;
    width: 100%;
    max-width: 540px;
    max-height: 92vh;
    display: flex;
    flex-direction: column;
    padding-bottom: env(safe-area-inset-bottom, 20px);
    animation: slideUpMobile 0.4s cubic-bezier(0, 0.55, 0.45, 1);

    @media (min-width: 600px) {
        border-radius: 24px;
        max-height: 90vh;
        animation: slideUpDesktop 0.3s ease-out;
    }

    @keyframes slideUpMobile {
        from { transform: translateY(100%); }
        to { transform: translateY(0); }
    }

    @keyframes slideUpDesktop {
        from { transform: translateY(30px); opacity: 0; }
        to { transform: translateY(0); opacity: 1; }
    }
`;

const Header = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 20px 20px 0;
`;

const Titulo = styled.div`
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 16px;
    font-weight: 700;
    color: #fff;
`;

const BtnFechar = styled.button`
    background: transparent;
    border: none;
    color: #8d8d99;
    cursor: pointer;
    display: flex;
    align-items: center;
    &:hover { color: #fff; }
`;

const Corpo = styled.div`
    padding: 20px;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    flex: 1;

    &::-webkit-scrollbar { width: 6px; }
    &::-webkit-scrollbar-thumb {
        background: rgba(255, 255, 255, 0.1);
        border-radius: 4px;
    }
`;

const Label = styled.div`
    font-size: 12px;
    font-weight: 600;
    color: #8d8d99;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    margin-bottom: 10px;
`;

const ChipsRow = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
`;

const Chip = styled.button`
    padding: 8px 16px;
    border-radius: 20px;
    border: 1.5px solid ${p => p.$ativo ? "#4facfe" : "rgba(255,255,255,0.12)"};
    background: ${p => p.$ativo ? "rgba(79,172,254,0.15)" : "transparent"};
    color: ${p => p.$ativo ? "#4facfe" : "#8d8d99"};
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.15s;
    &:hover { border-color: #4facfe; color: #4facfe; }
`;

const Input = styled.input`
    width: 100%;
    background: rgba(255,255,255,0.05);
    border: 1.5px solid rgba(255,255,255,0.1);
    border-radius: 12px;
    padding: 12px 16px;
    color: #fff;
    font-size: 14px;
    outline: none;
    box-sizing: border-box;
    &:focus { border-color: #4facfe; }
    color-scheme: dark;
`;

const Textarea = styled.textarea`
    width: 100%;
    background: rgba(255,255,255,0.05);
    border: 1.5px solid rgba(255,255,255,0.1);
    border-radius: 12px;
    padding: 12px 16px;
    color: #fff;
    font-size: 14px;
    resize: vertical;
    outline: none;
    font-family: inherit;
    line-height: 1.6;
    box-sizing: border-box;
    height: 100px;
    &:focus { border-color: #4facfe; }
`;

const Contador = styled.div`
    text-align: right;
    font-size: 11px;
    color: ${p => p.$aviso ? "#f39c12" : "#555"};
    margin-top: 4px;
    margin-bottom: 20px;
`;

const BtnEnviar = styled.button`
    height: 52px;
    background: linear-gradient(135deg, #4facfe, #00f2fe);
    color: #111;
    border: 0;
    border-radius: 14px;
    font-weight: 800;
    font-size: 15px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    cursor: pointer;
    transition: filter 0.2s;
    flex-shrink: 0;
    &:hover:not(:disabled) { filter: brightness(1.08); }
    &:disabled { opacity: 0.5; cursor: not-allowed; }
`;

const Select = styled.select`
    width: 100%;
    background: rgba(255,255,255,0.05);
    border: 1.5px solid rgba(255,255,255,0.1);
    border-radius: 12px;
    padding: 12px 16px;
    color: #fff;
    font-size: 14px;
    outline: none;
    cursor: pointer;
    box-sizing: border-box;
    &:focus { border-color: #4facfe; }

    option {
        background: #111;
        color: #fff;
    }
`;

const AvisoDebito = styled.div`
    margin-top: 12px;
    padding: 12px 14px;
    border-radius: 12px;
    background: rgba(230, 126, 34, 0.12);
    border: 1px solid rgba(230, 126, 34, 0.35);
    color: ${({ theme }) => theme.cores.texto};
    font-size: 12.5px;
    line-height: 1.5;

    strong {
        color: #e67e22;
    }
`;

const AvisoCredito = styled.div`
    margin-top: 12px;
    padding: 12px 14px;
    border-radius: 12px;
    background: rgba(46, 204, 113, 0.12);
    border: 1px solid rgba(46, 204, 113, 0.35);
    color: ${({ theme }) => theme.cores.texto};
    font-size: 12.5px;
    line-height: 1.5;

    strong {
        color: #2ecc71;
    }
`;

const ResumoSaldoBox = styled.div`
    margin-top: 16px;
    padding: 12px 14px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    background: ${({ $positivo }) => $positivo ? "rgba(46, 204, 113, 0.1)" : "rgba(231, 76, 60, 0.1)"};
    border: 1px solid ${({ $positivo }) => $positivo ? "rgba(46, 204, 113, 0.3)" : "rgba(231, 76, 60, 0.3)"};

    div {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .label {
        font-size: 11px;
        color: ${({ theme }) => theme.cores.texto2};
        font-weight: 600;
    }

    strong {
        font-size: 16px;
        font-weight: 800;
        color: ${({ $positivo }) => $positivo ? "#2ecc71" : "#e74c3c"};
    }

    .pill-limite {
        font-size: 11px;
        font-weight: 700;
        padding: 4px 10px;
        border-radius: 999px;
        background: rgba(46, 204, 113, 0.16);
        color: #2ecc71;
    }
`;

const AvisoErroSaldo = styled.div`
    margin-top: 12px;
    padding: 12px 14px;
    border-radius: 12px;
    background: rgba(231, 76, 60, 0.12);
    border: 1px solid rgba(231, 76, 60, 0.35);
    color: ${({ theme }) => theme.cores.texto};
    font-size: 12.5px;
    line-height: 1.5;

    strong {
        color: #e74c3c;
    }
`;

const AtalhosSaldoRow = styled.div`
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 10px;
`;

const BtnAtalhoSaldo = styled.button`
    padding: 6px 11px;
    border-radius: 8px;
    border: 1px solid ${({ theme }) => theme.cores.azul}44;
    background: ${({ theme }) => theme.cores.azul}14;
    color: ${({ theme }) => theme.cores.azul};
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.15s;

    &:hover {
        background: ${({ theme }) => theme.cores.azul};
        color: #fff;
    }
`;

const GradeHorasExtras = styled.div`
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
`;

const SubLabelInput = styled.span`
    display: block;
    font-size: 11px;
    font-weight: 600;
    color: ${({ theme }) => theme.cores.texto2};
    margin-bottom: 5px;
`;


