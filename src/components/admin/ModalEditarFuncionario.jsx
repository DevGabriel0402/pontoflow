import React, { useState, useEffect, useRef } from "react";
import styled from "styled-components";
import { toast } from "react-hot-toast";
import { FiEdit2, FiX, FiCalendar } from "react-icons/fi";
import { doc, updateDoc } from "firebase/firestore";
import { format, addDays } from "date-fns";
import { db } from "../../services/firebase";
import SeletorAcordeao from "../SeletorAcordeao";
import { useConfig } from "../../contexts/ConfigContexto";
import { maskMatricula, unmaskMatricula } from "../../utils/mascaras";
import { useAuth } from "../../contexts/AuthContexto";
import { resolverJornadaDoDia } from "../../utils/pontoUtils";

export default function ModalEditarFuncionario({ aberto, funcionario, onFechar }) {
  const { config } = useConfig();
  const { isSuperAdmin } = useAuth();

  const temPonto = (id) => {
    const ativos = config?.regras?.pontosAtivos || ['entrada', 'saida'];
    return ativos.includes(id);

  };
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [dataNascimento, setDataNascimento] = useState("");
  const [role, setRole] = useState("colaborador");
  const [funcao, setFuncao] = useState("");
  const [cargaHorariaSemanal, setCargaHorariaSemanal] = useState("44 Horas");
  const [matricula, setMatricula] = useState("");
  const [exigirGeo, setExigirGeo] = useState(true);

  const FUNCOES_ADMIN = [
    "Presidente",
    "Vice Presidente",
    "Coordenador(a)",
    "Gerente",
    "Diretor(a)",
    "Secretário(a)",
    "Consultor(a)",
    "Desenvolvedor(a)",
    "Outro"
  ];

  // Jornada (Segunda a Domingo)
  const [jornadas, setJornadas] = useState({
    segunda: { entrada: "08:00", inicioIntervalo: "12:00", fimIntervalo: "13:00", saida: "17:00", ativo: true },
    terca: { entrada: "08:00", inicioIntervalo: "12:00", fimIntervalo: "13:00", saida: "17:00", ativo: true },
    quarta: { entrada: "08:00", inicioIntervalo: "12:00", fimIntervalo: "13:00", saida: "17:00", ativo: true },
    quinta: { entrada: "08:00", inicioIntervalo: "12:00", fimIntervalo: "13:00", saida: "17:00", ativo: true },
    sexta: { entrada: "08:00", inicioIntervalo: "12:00", fimIntervalo: "13:00", saida: "17:00", ativo: true },
    sabado: { entrada: "08:00", inicioIntervalo: "12:00", fimIntervalo: "13:00", saida: "12:00", ativo: false },
    domingo: { entrada: "08:00", inicioIntervalo: "12:00", fimIntervalo: "13:00", saida: "12:00", ativo: false },
  });

  const diasSemanaInfo = [
    { key: "segunda", label: "Segunda" },
    { key: "terca", label: "Terça" },
    { key: "quarta", label: "Quarta" },
    { key: "quinta", label: "Quinta" },
    { key: "sexta", label: "Sexta" },
    { key: "sabado", label: "Sábado" },
    { key: "domingo", label: "Domingo" },
  ];

  const [carregando, setCarregando] = useState(false);
  const [dataVigenciaJornada, setDataVigenciaJornada] = useState(() =>
    format(addDays(new Date(), 1), "yyyy-MM-dd")
  );
  const jornadaOriginalRef = useRef(null);
  const cargaOriginalRef = useRef("44 Horas");

  // Preenche os campos com os dados do funcionário
  useEffect(() => {
    if (funcionario) {
      setNome(funcionario.nome || "");
      setEmail(funcionario.email || "");
      setDataNascimento(funcionario.dataNascimento || "");
      setRole(funcionario.role || "colaborador");
      setFuncao(funcionario.funcao || "");
      const hojeKey = format(new Date(), "yyyy-MM-dd");
      const jornadaResolvida = resolverJornadaDoDia(
        funcionario.jornadas || funcionario.jornada,
        funcionario.cargaHorariaSemanal || "44 Horas",
        funcionario.historicoJornadas,
        hojeKey
      );

      const cargaInit =
        (Array.isArray(funcionario.historicoJornadas) && funcionario.historicoJornadas.length > 0
          ? (
              [...funcionario.historicoJornadas]
                .filter((h) => h && h.aPartirDe && h.aPartirDe <= hojeKey)
                .sort((a, b) => a.aPartirDe.localeCompare(b.aPartirDe))
                .pop()?.cargaHorariaSemanal
            )
          : null) ||
        funcionario.cargaHorariaSemanal ||
        "44 Horas";
      setCargaHorariaSemanal(cargaInit);
      cargaOriginalRef.current = cargaInit;
      setMatricula(maskMatricula(funcionario.matricula || ""));
      setExigirGeo(funcionario.exigirGeo !== false);
      setDataVigenciaJornada(format(addDays(new Date(), 1), "yyyy-MM-dd"));

      const jAtual = jornadaResolvida?.jornadas;
      if (jAtual && (jAtual.segunda || jAtual.domingo)) {
        setJornadas(jAtual);
        jornadaOriginalRef.current = jAtual;
      } else if (jAtual && jAtual.entrada) {
        // Modo legado: copia os horários antigos para os dias úteis
        const l = jAtual;
        const copiaLegada = {
          entrada: l.entrada || "08:00",
          inicioIntervalo: l.inicioIntervalo || "12:00",
          fimIntervalo: l.fimIntervalo || "13:00",
          saida: l.saida || "17:00",
          ativo: true
        };
        const jornadasLegadas = {
          segunda: { ...copiaLegada },
          terca: { ...copiaLegada },
          quarta: { ...copiaLegada },
          quinta: { ...copiaLegada },
          sexta: { ...copiaLegada },
          sabado: { entrada: "08:00", inicioIntervalo: "12:00", fimIntervalo: "13:00", saida: "12:00", ativo: false },
          domingo: { entrada: "08:00", inicioIntervalo: "12:00", fimIntervalo: "13:00", saida: "12:00", ativo: false },
        };
        setJornadas(jornadasLegadas);
        jornadaOriginalRef.current = jornadasLegadas;
      } else {
        jornadaOriginalRef.current = null;
      }
    }
  }, [funcionario]);

  const houveMudancaJornada = Boolean(
    jornadaOriginalRef.current && (
      JSON.stringify(jornadas) !== JSON.stringify(jornadaOriginalRef.current) ||
      cargaHorariaSemanal !== cargaOriginalRef.current
    )
  );

  const handleSalvar = async (e) => {
    e.preventDefault();
    if (!funcionario?.id) return;

    setCarregando(true);
    try {
      const payload = {
        nome: nome.trim(),
        dataNascimento,
        role,
        funcao: funcao.trim() || null,
        exigirGeo,
        jornadas,
        cargaHorariaSemanal,
        matricula: unmaskMatricula(matricula, config?.regras?.digitosMatricula),
        status: 'ativo' // Remove o status 'novo' ao salvar as edições
      };

      // Preserva todo o Banco de Horas anterior versionando a jornada a partir da data de vigência (padrão: amanhã)
      if (houveMudancaJornada) {
        const vigenciaKey = dataVigenciaJornada || format(addDays(new Date(), 1), "yyyy-MM-dd");
        const historicoExistente = Array.isArray(funcionario.historicoJornadas)
          ? [...funcionario.historicoJornadas]
          : [];

        if (historicoExistente.length === 0 && jornadaOriginalRef.current) {
          historicoExistente.push({
            aPartirDe: "2000-01-01",
            jornadas: jornadaOriginalRef.current,
            cargaHorariaSemanal: cargaOriginalRef.current,
          });
        }

        const historicoSemDuplicata = historicoExistente.filter(
          (item) => item && item.aPartirDe !== vigenciaKey
        );

        historicoSemDuplicata.push({
          aPartirDe: vigenciaKey,
          jornadas,
          cargaHorariaSemanal,
        });

        historicoSemDuplicata.sort((a, b) => a.aPartirDe.localeCompare(b.aPartirDe));
        payload.historicoJornadas = historicoSemDuplicata;
      }

      await updateDoc(doc(db, "users", funcionario.id), payload);
      if (houveMudancaJornada) {
        const vigFmt = format(new Date(`${(dataVigenciaJornada || format(addDays(new Date(), 1), "yyyy-MM-dd"))}T12:00:00`), "dd/MM/yyyy");
        toast.success(`Funcionário atualizado! Nova jornada válida a partir de ${vigFmt} (saldo anterior preservado).`);
      } else {
        toast.success("Funcionário atualizado!");
      }
      onFechar();
    } catch (err) {
      console.error(err);
      toast.error(err?.message || "Erro ao salvar.");
    } finally {
      setCarregando(false);
    }
  };

  if (!aberto || !funcionario) return null;

  return (
    <Overlay>
      <Modal>
        <Topo>
          <Titulo>
            <FiEdit2 size={18} />
            Editar Funcionário
            {funcionario.status === 'novo' && <NovoBadge>Novo</NovoBadge>}
          </Titulo>
          <Fechar onClick={onFechar}>
            <FiX size={18} />
          </Fechar>
        </Topo>

        <Form onSubmit={handleSalvar}>
          <Campo>
            <label>Nome</label>
            <input value={nome} onChange={(e) => setNome(e.target.value)} />
          </Campo>

          <Campo>
            <label>Email</label>
            <input value={email} disabled style={{ opacity: 0.5 }} title="Email não pode ser alterado" />
          </Campo>

          <Campo>
            <label>Data de Nascimento</label>
            <input type="date" value={dataNascimento} onChange={(e) => setDataNascimento(e.target.value)} />
          </Campo>

          <Campo style={{ background: 'rgba(255,255,255,0.03)', padding: '12px 16px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer', margin: 0 }}>
              <div>
                <strong style={{ display: 'block', fontSize: 13, color: '#fff' }}>📍 Exigir Localização (Geofencing)</strong>
                <span style={{ fontSize: 11, color: '#8d8d99', fontWeight: 400, display: 'block', marginTop: 2 }}>
                  {exigirGeo ? "Ativado: exige estar dentro do raio da empresa para bater ponto." : "Desativado: permite bater ponto de qualquer local sem restrição de raio."}
                </span>
              </div>
              <input
                type="checkbox"
                checked={exigirGeo}
                onChange={(e) => setExigirGeo(e.target.checked)}
                style={{ width: 20, height: 20, cursor: 'pointer', accentColor: '#2f81f7', flexShrink: 0, marginLeft: 12 }}
              />
            </label>
          </Campo>

          <Campo>
            <label>Matrícula / ID do Funcionário {config?.regras?.loginPorMatricula && <span style={{ color: '#eb4d4b' }}>*</span>}</label>
            <input
              value={matricula}
              onChange={(e) => setMatricula(maskMatricula(e.target.value, config?.regras?.digitosMatricula))}
              placeholder={`${"0".repeat((config?.regras?.digitosMatricula || 8) - 1)}-0`}
              required={config?.regras?.loginPorMatricula}
            />
          </Campo>

          <Campo>
            <label>Tipo de Acesso</label>
            <RoleSelector>
              <RoleOption
                $ativo={role === 'colaborador'}
                onClick={() => setRole('colaborador')}
                type="button"
              >
                Colaborador
              </RoleOption>
              <RoleOption
                $ativo={role === 'admin'}
                onClick={() => { setRole('admin'); setCargaHorariaSemanal('Livre'); }}
                type="button"
              >
                Administrador
              </RoleOption>
            </RoleSelector>
          </Campo>

          {role === 'colaborador' ? (
            <Campo>
              <label>Função / Cargo</label>
              <input
                value={funcao}
                onChange={(e) => setFuncao(e.target.value)}
                placeholder="Ex: Professor, Secretário..."
              />
            </Campo>
          ) : (
            <Campo>
              <label>Função do Administrador</label>
              <Select
                value={funcao}
                onChange={(e) => setFuncao(e.target.value)}
              >
                <option value="">Selecione a função...</option>
                {FUNCOES_ADMIN.map(f => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </Select>
            </Campo>
          )}

          <>
            <Campo>
              <label>Carga Horária Semanal</label>
              <SeletorWrapper>
                <SeletorAcordeao
                  opcoes={[
                    { value: "44 Horas", label: "44 Horas" },
                    { value: "40 Horas", label: "40 Horas" },
                    { value: "30 Horas", label: "30 Horas" },
                    { value: "Livre", label: "Livre" }
                  ]}
                  value={cargaHorariaSemanal}
                  onChange={setCargaHorariaSemanal}
                  disabled={role === 'admin' && !isSuperAdmin}
                />
              </SeletorWrapper>
            </Campo>

            <Separador />

            <label style={{ fontSize: 13, fontWeight: 700, color: '#e1e1e6' }}>Jornadas Diárias (Opcional)</label>
            {houveMudancaJornada && (
              <AvisoVigenciaBox>
                <div className="aviso-topo">
                  <FiCalendar size={15} />
                  <strong>Saldo anterior do Banco de Horas preservado</strong>
                </div>
                <p>
                  Os dias anteriores continuarão usando o horário antigo. O novo horário passará a contar a partir da data abaixo:
                </p>
                <input
                  type="date"
                  value={dataVigenciaJornada}
                  onChange={(e) => setDataVigenciaJornada(e.target.value)}
                />
              </AvisoVigenciaBox>
            )}
            <JornadaArea style={{ opacity: (role === 'admin' && !isSuperAdmin) ? 0.5 : 1, pointerEvents: (role === 'admin' && !isSuperAdmin) ? 'none' : 'auto' }}>
              {diasSemanaInfo.map((dia) => {
                const conf = jornadas[dia.key];
                return (
                  <DiaRow key={dia.key} $ativo={conf.ativo}>
                    <DiaHeader>
                      <label>
                        <input
                          type="checkbox"
                          checked={conf.ativo}
                          onChange={(e) => setJornadas(pd => ({
                            ...pd,
                            [dia.key]: { ...pd[dia.key], ativo: e.target.checked }
                          }))}
                        />
                        {dia.label}
                      </label>
                    </DiaHeader>

                    {conf.ativo && (
                      <HorariosInputs>
                        <InputSlim
                          type="time"
                          value={conf.entrada}
                          title="Entrada"
                          onChange={e => setJornadas(pd => ({ ...pd, [dia.key]: { ...conf, entrada: e.target.value } }))}
                        />
                        <InputSlim
                          type="time"
                          value={conf.saida}
                          title="Saída"
                          onChange={e => setJornadas(pd => ({ ...pd, [dia.key]: { ...conf, saida: e.target.value } }))}
                        />
                      </HorariosInputs>
                    )}
                  </DiaRow>
                );
              })}
            </JornadaArea>
          </>

          <Rodape>
            <BtnGhost type="button" onClick={onFechar}>Cancelar</BtnGhost>
            <BtnPrimary disabled={carregando || !nome.trim()}>
              {carregando ? "Salvando..." : "Salvar"}
            </BtnPrimary>
          </Rodape>
        </Form>
      </Modal>
    </Overlay>
  );
}

/* ─── STYLED COMPONENTS ─── */

const Overlay = styled.div`
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.55);
  display: grid;
  place-items: center;
  padding: 16px;
  z-index: 999;
`;

const Modal = styled.div`
  width: 100%;
  max-width: 520px;
  background: ${({ theme }) => theme.cores.superficie2};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  border-radius: ${({ theme }) => theme.raio.xl};
  box-shadow: ${({ theme }) => theme.sombra.suave};
  overflow: hidden;
  max-height: 90vh;
  overflow-y: auto;
`;

const Topo = styled.div`
  padding: 14px 14px 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

const Titulo = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 900;
`;

const NovoBadge = styled.span`
  background: ${({ theme }) => theme.cores.azul};
  color: #fff;
  font-size: 10px;
  padding: 2px 8px;
  border-radius: 4px;
  text-transform: uppercase;
  margin-left: 8px;
`;

const Fechar = styled.button`
  border: 1px solid ${({ theme }) => theme.cores.borda};
  background: ${({ theme }) => theme.cores.superficie};
  color: ${({ theme }) => theme.cores.texto2};
  height: 34px;
  width: 34px;
  border-radius: 10px;
`;

const Form = styled.form`
  padding: 0 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 75vh;
  overflow-y: auto;

  &::-webkit-scrollbar {
    width: 6px;
  }
  &::-webkit-scrollbar-thumb {
    background: ${({ theme }) => theme.cores.borda};
    border-radius: 4px;
  }
`;

const Campo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;

  label {
    font-size: 12px;
    color: ${({ theme }) => theme.cores.texto2};
  }

  input {
    height: 44px;
    padding: 0 12px;
    border-radius: ${({ theme }) => theme.raio.lg};
    border: 1px solid ${({ theme }) => theme.cores.borda};
    background: ${({ theme }) => theme.cores.superficie};
    color: ${({ theme }) => theme.cores.texto};
    outline: none;

    &::-webkit-calendar-picker-indicator {
      filter: ${({ theme }) => theme.nome === "dark" ? "invert(1)" : "none"};
    }
  }
`;

const Rodape = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 12px;

  @media (max-width: 480px) {
    flex-direction: column-reverse;
    button { width: 100%; }
  }
`;

const BtnGhost = styled.button`
  height: 42px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid ${({ theme }) => theme.cores.borda};
  background: transparent;
  color: ${({ theme }) => theme.cores.texto2};
  font-weight: 900;
`;

const BtnPrimary = styled.button`
  height: 42px;
  padding: 0 14px;
  border-radius: 999px;
  border: 0;
  background: ${({ theme }) => theme.cores.azul};
  color: #fff;
  font-weight: 900;
  opacity: ${({ disabled }) => (disabled ? 0.6 : 1)};
`;

const RoleSelector = styled.div`
  display: flex;
  background: ${({ theme }) => theme.cores.superficie};
  padding: 4px;
  border-radius: ${({ theme }) => theme.raio.lg};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  gap: 4px;
`;

const SeletorWrapper = styled.div`
  width: 100%;
`;

const RoleOption = styled.button`
  flex: 1;
  height: 36px;
  border: 0;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.2s;
  background: ${({ $ativo, theme }) => $ativo ? theme.cores.azul : "transparent"};
  color: ${({ $ativo, theme }) => $ativo ? "#fff" : theme.cores.texto2};

  &:hover {
    background: ${({ $ativo, theme }) => $ativo ? theme.cores.azul : theme.cores.superficie2};
  }
`;

const Separador = styled.div`
  height: 1px;
  background: ${({ theme }) => theme.cores.borda};
  margin: 4px 0;
`;

const JornadaArea = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const DiaRow = styled.div`
  background: ${({ theme, $ativo }) => $ativo ? theme.cores.superficie : "transparent"};
  border: 1px solid ${({ theme, $ativo }) => $ativo ? theme.cores.borda : "transparent"};
  border-radius: 12px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  opacity: ${({ $ativo }) => $ativo ? 1 : 0.6};
  transition: all 0.2s;
`;

const DiaHeader = styled.div`
  font-weight: 700;
  font-size: 13px;
  color: ${({ theme }) => theme.cores.texto};
  
  label {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }

  input[type="checkbox"] {
    accent-color: ${({ theme }) => theme.cores.azul};
    width: 16px;
    height: 16px;
    cursor: pointer;
  }
`;

const HorariosInputs = styled.div`
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;

  @media (max-width: 480px) {
    grid-template-columns: repeat(2, 1fr);
  }
`;

const InputSlim = styled.input`
  height: 36px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid ${({ theme }) => theme.cores.borda};
  background: ${({ theme }) => theme.cores.inputFundo};
  color: ${({ theme }) => theme.cores.texto};
  font-size: 13px;
  outline: none;

  &::-webkit-calendar-picker-indicator {
    filter: ${({ theme }) => theme.nome === "dark" ? "invert(1)" : "none"};
  }
  &:focus {
    border-color: ${({ theme }) => theme.cores.azul};
  }
`;

const Select = styled.select`
  height: 44px;
  padding: 0 12px;
  border-radius: ${({ theme }) => theme.raio.lg};
  border: 1px solid ${({ theme }) => theme.cores.borda};
  background: ${({ theme }) => theme.cores.superficie};
  color: ${({ theme }) => theme.cores.texto};
  outline: none;
  cursor: pointer;

  option {
    background: ${({ theme }) => theme.cores.superficie2};
    color: ${({ theme }) => theme.cores.texto};
  }
`;

const AvisoVigenciaBox = styled.div`
  padding: 12px 14px;
  border-radius: 12px;
  background: rgba(47, 129, 247, 0.1);
  border: 1px solid rgba(47, 129, 247, 0.35);
  display: flex;
  flex-direction: column;
  gap: 8px;

  .aviso-topo {
    display: flex;
    align-items: center;
    gap: 8px;
    color: ${({ theme }) => theme.cores.azul};
    font-size: 12.5px;

    strong {
      font-weight: 800;
    }
  }

  p {
    margin: 0;
    font-size: 12px;
    color: ${({ theme }) => theme.cores.texto2};
    line-height: 1.45;
  }

  input[type="date"] {
    height: 38px;
    padding: 0 12px;
    border-radius: 8px;
    border: 1px solid ${({ theme }) => theme.cores.borda};
    background: ${({ theme }) => theme.cores.superficie};
    color: ${({ theme }) => theme.cores.texto};
    font-size: 13px;
    font-weight: 600;
    outline: none;

    &::-webkit-calendar-picker-indicator {
      filter: ${({ theme }) => theme.nome === "dark" ? "invert(1)" : "none"};
    }
  }
`;
