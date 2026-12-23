import React from "react";
import styled from "styled-components";
import { NavLink } from "react-router-dom";
import { FiHome, FiClock, FiShield } from "react-icons/fi";
import { useAuth } from "../contexts/AuthContexto";

export default function TabbarMobile({ mostrarAdmin }) {
  const { empresaConfig } = useAuth();
  const corPrimaria = empresaConfig?.config?.visual?.corPrimaria || "#2f81f7";
  const cols = mostrarAdmin ? 3 : 2;

  return (
    <Barra aria-label="Navegação principal" $cols={cols} style={{ "--cor-primaria": corPrimaria }}>
      <Item to="/home" aria-label="Início">
        <FiHome size={18} aria-hidden="true" />
        <span>Home</span>
      </Item>

      <Item to="/historico" aria-label="Histórico">
        <FiClock size={18} aria-hidden="true" />
        <span>Histórico</span>
      </Item>

      {mostrarAdmin && (
        <Item to="/admin" aria-label="Painel Administrativo">
          <FiShield size={18} aria-hidden="true" />
          <span>Admin</span>
        </Item>
      )}
    </Barra>
  );
}

const Barra = styled.nav`
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  bottom: 12px;
  width: calc(100% - 32px);
  max-width: 600px;
  min-height: 64px;
  background: ${({ theme }) => theme.cores.tabbarFundo};
  backdrop-filter: blur(16px) saturate(180%);
  -webkit-backdrop-filter: blur(16px) saturate(180%);
  border: 1px solid ${({ theme }) => theme.cores.tabbarBorda};
  border-radius: 22px;
  display: grid;
  grid-template-columns: repeat(${({ $cols }) => $cols}, 1fr);
  padding: 6px 10px;
  z-index: 999;
  box-shadow: ${({ theme }) => theme.sombra.forte};
  transition: background 0.2s ease, border-color 0.2s ease;

  @media (max-width: 768px) {
    bottom: 0;
    width: 100%;
    max-width: 100%;
    border-radius: 22px 22px 0 0;
    border-left: 0;
    border-right: 0;
    border-bottom: 0;
    padding: 8px 12px max(10px, env(safe-area-inset-bottom, 10px));
  }
`;

const baseItem = `
  border: 0;
  background: transparent;
  min-height: 44px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 11px;
  color: var(--cor-tabbar-texto, inherit);
`;

const Item = styled(NavLink)`
  ${baseItem}
  text-decoration: none;
  cursor: pointer;
  color: ${({ theme }) => theme.cores.texto2};

  &.active {
    color: var(--cor-primaria, ${({ theme }) => theme.cores.azul});
  }
`;

const Desativado = styled.div`
  ${baseItem}
  opacity: 0.35;
`;