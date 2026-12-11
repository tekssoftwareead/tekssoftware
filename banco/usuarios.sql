-- =====================================================================================
-- Teks Software: GERENCIAR USUÁRIOS PELO PAINEL ADMIN (aba "Usuários").
-- Cria funções no banco que só um ADMIN consegue usar:
--   listar contas, criar conta com senha, mudar perfil/sistemas/validade, trocar senha,
--   ativar/desativar e excluir.
-- Não apaga nem altera nenhum dado existente. Pode rodar mais de uma vez sem problema.
-- Como rodar: Supabase (banco do SITE 1) > SQL Editor > New query > cole tudo > Run.
-- Precisa ter rodado antes o banco/site1-complementos.sql (as funções portal_* vêm de lá;
-- por garantia, elas são recriadas aqui também).
-- =====================================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- Ajudantes de permissão (iguais aos do site1-complementos.sql) ----------
create or replace function public.portal_papel() returns text
language sql security definer set search_path = public stable as $$
  select papel from public.perfis where id = auth.uid() and ativo;
$$;

create or replace function public.portal_eh_admin() returns boolean
language sql security definer set search_path = public stable as $$
  select coalesce(public.portal_papel() = 'admin', false);
$$;

create or replace function public.portal_admin_exigir() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.portal_eh_admin() then
    raise exception 'Somente administradores podem fazer isso.' using errcode = '42501';
  end if;
end;
$$;

-- ---------- LISTAR (todas as contas do login, mesmo as que ainda não têm perfil) ----------
drop function if exists public.portal_admin_listar_usuarios();
create function public.portal_admin_listar_usuarios()
returns table (
  id uuid, email text, nome text, papel text, ativo boolean,
  criado_em timestamptz, ultimo_acesso timestamptz, email_confirmado boolean, acessos jsonb
)
language plpgsql security definer set search_path = public, auth as $$
begin
  perform public.portal_admin_exigir();
  return query
    select u.id,
           coalesce(p.email::text, u.email::text),
           p.nome::text,
           p.papel::text,
           coalesce(p.ativo, false),
           u.created_at,
           u.last_sign_in_at,
           (u.email_confirmed_at is not null),
           coalesce((
             select jsonb_agg(jsonb_build_object('categoria_id', a.categoria_id, 'valido_ate', a.valido_ate)
                              order by a.categoria_id::text)
             from public.acessos a where a.user_id = u.id
           ), '[]'::jsonb)
    from auth.users u
    left join public.perfis p on p.id = u.id
    order by lower(coalesce(p.nome::text, p.email::text, u.email::text));
end;
$$;

-- ---------- SALVAR perfil + sistemas liberados ----------
-- p_acessos: lista [{ "categoria_id": "powerchef", "valido_ate": "2027-12-31" }, ...]
--            null = não mexe nos sistemas liberados.
create or replace function public.portal_admin_salvar_usuario(
  p_user uuid, p_nome text, p_papel text, p_ativo boolean,
  p_acessos jsonb default null, p_email text default null
) returns void
language plpgsql security definer set search_path = public, auth as $$
declare v_email text;
begin
  perform public.portal_admin_exigir();

  if p_papel is null or p_papel not in ('admin', 'aluno', 'cliente') then
    raise exception 'Escolha um perfil válido (cliente, aluno ou administrador).';
  end if;
  if p_user = auth.uid() and (p_papel <> 'admin' or not coalesce(p_ativo, true)) then
    raise exception 'Você não pode tirar o seu próprio acesso de administrador.';
  end if;

  select u.email into v_email from auth.users u where u.id = p_user;
  if v_email is null then raise exception 'Conta não encontrada.'; end if;

  insert into public.perfis (id, email, nome, papel, ativo)
  values (p_user, coalesce(p_email, v_email), nullif(trim(p_nome), ''), p_papel, coalesce(p_ativo, true))
  on conflict (id) do update
    set nome = excluded.nome,
        papel = excluded.papel,
        ativo = excluded.ativo,
        email = coalesce(public.perfis.email, excluded.email);

  if p_acessos is not null then
    delete from public.acessos where user_id = p_user;
    if jsonb_array_length(p_acessos) > 0 then
      insert into public.acessos (user_id, categoria_id, valido_ate)
      select p_user, r.categoria_id, r.valido_ate
      from jsonb_populate_recordset(null::public.acessos, p_acessos) r
      where r.categoria_id is not null;
    end if;
  end if;
end;
$$;

-- ---------- CRIAR conta (já confirmada, entra na hora com a senha definida) ----------
create or replace function public.portal_admin_criar_usuario(
  p_email text, p_senha text, p_nome text, p_papel text,
  p_ativo boolean default true, p_acessos jsonb default '[]'::jsonb
) returns uuid
language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  v_id uuid := gen_random_uuid();
  v_email text := lower(trim(p_email));
begin
  perform public.portal_admin_exigir();

  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Digite um e-mail válido.';
  end if;
  if length(coalesce(p_senha, '')) < 6 then
    raise exception 'A senha precisa ter pelo menos 6 caracteres.';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Já existe uma conta com este e-mail.';
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    crypt(p_senha, gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('nome', nullif(trim(p_nome), '')), now(), now(),
    '', '', '', ''
  );

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
          'email', now(), now(), now());

  perform public.portal_admin_salvar_usuario(v_id, p_nome, p_papel, p_ativo, coalesce(p_acessos, '[]'::jsonb), v_email);
  return v_id;
end;
$$;

-- ---------- TROCAR A SENHA de uma conta (também confirma o e-mail, se faltava) ----------
create or replace function public.portal_admin_definir_senha(p_user uuid, p_senha text) returns void
language plpgsql security definer set search_path = public, auth, extensions as $$
begin
  perform public.portal_admin_exigir();
  if length(coalesce(p_senha, '')) < 6 then
    raise exception 'A senha precisa ter pelo menos 6 caracteres.';
  end if;
  update auth.users
     set encrypted_password = crypt(p_senha, gen_salt('bf')),
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         updated_at = now()
   where id = p_user;
  if not found then raise exception 'Conta não encontrada.'; end if;
end;
$$;

-- ---------- EXCLUIR conta ----------
create or replace function public.portal_admin_excluir_usuario(p_user uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  perform public.portal_admin_exigir();
  if p_user = auth.uid() then
    raise exception 'Você não pode excluir a sua própria conta.';
  end if;
  begin
    delete from public.acessos where user_id = p_user;
    delete from public.perfis where id = p_user;
    delete from auth.users where id = p_user;
  exception when foreign_key_violation then
    raise exception 'Esta conta tem dados ligados a ela e não pode ser excluída. Use "Desativar".';
  end;
end;
$$;

-- ---------- Quem pode chamar: só usuários logados (e as funções conferem se é admin) ----------
revoke all on function public.portal_admin_exigir() from public, anon;
revoke all on function public.portal_admin_listar_usuarios() from public, anon;
revoke all on function public.portal_admin_salvar_usuario(uuid, text, text, boolean, jsonb, text) from public, anon;
revoke all on function public.portal_admin_criar_usuario(text, text, text, text, boolean, jsonb) from public, anon;
revoke all on function public.portal_admin_definir_senha(uuid, text) from public, anon;
revoke all on function public.portal_admin_excluir_usuario(uuid) from public, anon;

grant execute on function public.portal_admin_listar_usuarios() to authenticated;
grant execute on function public.portal_admin_salvar_usuario(uuid, text, text, boolean, jsonb, text) to authenticated;
grant execute on function public.portal_admin_criar_usuario(text, text, text, text, boolean, jsonb) to authenticated;
grant execute on function public.portal_admin_definir_senha(uuid, text) to authenticated;
grant execute on function public.portal_admin_excluir_usuario(uuid) to authenticated;

-- avisa a API do Supabase que surgiram funções novas
notify pgrst, 'reload schema';
