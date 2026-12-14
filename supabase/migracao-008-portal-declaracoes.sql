-- Portal de declarações dos clientes (Maxi primeiro): login da empresa, estoque por ciclo e as
-- declarações que descontam desse estoque. Rodar no SQL Editor do Supabase (projeto "Certificado SEI").

-- Login de cada empresa cliente (um por empresa). A senha é guardada em scrypt, igual aos operadores.
create table if not exists madeireiras.portal_usuarios (
  id bigint generated always as identity primary key,
  login text not null unique,               -- minúsculas
  nome text not null,                       -- "Maxi Madeiras"
  empresa_cnpj text not null,               -- só dígitos
  senha_hash text not null,
  ativo boolean not null default true,
  visto_em timestamptz,
  created_at timestamptz not null default now()
);

-- Estoque: um registro por certificado mestre (ciclo). Saldo = quantidade tratada
-- - consumo anterior ao sistema (desdobrados do relatório) - declarações não canceladas.
create table if not exists madeireiras.estoque_ciclos (
  id bigint generated always as identity primary key,
  empresa_cnpj text not null,               -- só dígitos
  certificado text not null,                -- "052/2026"
  ciclo text not null,                      -- "UR010196SC281126"
  lote text,                                -- "1-196"
  modalidade text,                          -- "AQF", "Secagem em Estufa"
  produto text,                             -- "Paletes de madeira"
  data_tratamento text,                     -- dd/mm/aaaa
  hora text,                                -- 11h17m
  minutos integer,
  temperatura text,                         -- "56"
  quantidade numeric not null,              -- quantidade tratada (certificado mestre)
  unidade text,                             -- "UNIDADES", "m³"
  consumo_anterior numeric not null default 0,  -- desdobrados já emitidos (aba C.T. Desdobrados)
  origem text not null default 'relatorio',     -- relatorio | emissao | manual
  bloqueado boolean not null default false,     -- tira o ciclo do portal sem apagar
  atualizado_em timestamptz not null default now(),
  unique (empresa_cnpj, certificado)
);

create table if not exists madeireiras.declaracoes_estoque (
  id bigint generated always as identity primary key,
  empresa_cnpj text not null,
  estoque_id bigint not null references madeireiras.estoque_ciclos (id),
  certificado text not null,
  ciclo text not null,
  quantidade numeric not null check (quantidade > 0),
  exportador text,
  nfe text,
  dados jsonb not null,                     -- DadosDeclaracao completo (refaz o PDF igual)
  origem text not null default 'portal',    -- portal | equipe
  emitido_por text not null,                -- login de quem emitiu
  pdf_path text,                            -- declaracoes/<cnpj>/emitidas/<id>.pdf
  revisada_em timestamptz,
  revisada_por text,
  cancelada_em timestamptz,
  cancelada_por text,
  motivo_cancelamento text,
  created_at timestamptz not null default now()
);
create index if not exists declaracoes_estoque_ciclo_idx on madeireiras.declaracoes_estoque (estoque_id) where cancelada_em is null;
create index if not exists declaracoes_estoque_cnpj_idx on madeireiras.declaracoes_estoque (empresa_cnpj, created_at desc);

-- Saldo de cada ciclo.
create or replace view madeireiras.estoque_saldos as
select e.*,
  coalesce((select sum(d.quantidade) from madeireiras.declaracoes_estoque d where d.estoque_id = e.id and d.cancelada_em is null), 0) as declarado,
  e.quantidade - e.consumo_anterior
    - coalesce((select sum(d.quantidade) from madeireiras.declaracoes_estoque d where d.estoque_id = e.id and d.cancelada_em is null), 0) as saldo
from madeireiras.estoque_ciclos e;

-- Emissão atômica: trava o ciclo, confere o saldo e grava. Duas emissões ao mesmo tempo no mesmo
-- ciclo esperam uma pela outra, então o saldo nunca fica negativo.
create or replace function madeireiras.emitir_declaracao(
  p_empresa_cnpj text, p_estoque_id bigint, p_quantidade numeric, p_exportador text, p_nfe text,
  p_dados jsonb, p_origem text, p_emitido_por text
) returns table (id bigint, saldo numeric)
language plpgsql as $$
declare
  v_ciclo madeireiras.estoque_ciclos%rowtype;
  v_saldo numeric;
  v_id bigint;
begin
  select * into v_ciclo from madeireiras.estoque_ciclos c
   where c.id = p_estoque_id and c.empresa_cnpj = p_empresa_cnpj for update;
  if not found then raise exception 'CICLO_INEXISTENTE'; end if;
  if v_ciclo.bloqueado then raise exception 'CICLO_BLOQUEADO'; end if;
  select v_ciclo.quantidade - v_ciclo.consumo_anterior - coalesce(sum(d.quantidade), 0) into v_saldo
    from madeireiras.declaracoes_estoque d where d.estoque_id = p_estoque_id and d.cancelada_em is null;
  if p_quantidade <= 0 then raise exception 'QUANTIDADE_INVALIDA'; end if;
  if p_quantidade > v_saldo then raise exception 'SALDO_INSUFICIENTE:%', v_saldo; end if;
  insert into madeireiras.declaracoes_estoque (empresa_cnpj, estoque_id, certificado, ciclo, quantidade, exportador, nfe, dados, origem, emitido_por)
  values (p_empresa_cnpj, p_estoque_id, v_ciclo.certificado, v_ciclo.ciclo, p_quantidade, p_exportador, p_nfe, p_dados, p_origem, p_emitido_por)
  returning declaracoes_estoque.id into v_id;
  return query select v_id, v_saldo - p_quantidade;
end $$;

alter table madeireiras.portal_usuarios enable row level security;
alter table madeireiras.estoque_ciclos enable row level security;
alter table madeireiras.declaracoes_estoque enable row level security;
-- Só o backend (service role) acessa; sem policies = sem acesso pela chave anon.
grant all on madeireiras.portal_usuarios, madeireiras.estoque_ciclos, madeireiras.declaracoes_estoque to service_role;
grant select on madeireiras.estoque_saldos to service_role;
grant all on all sequences in schema madeireiras to service_role;
grant execute on function madeireiras.emitir_declaracao(text, bigint, numeric, text, text, jsonb, text, text) to service_role;
revoke execute on function madeireiras.emitir_declaracao(text, bigint, numeric, text, text, jsonb, text, text) from public, anon, authenticated;

notify pgrst, 'reload schema';
