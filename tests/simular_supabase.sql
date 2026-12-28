-- Imita auth, storage y vault de Supabase para correr flujo.sql en un Postgres local vacío. NO lo ejecutes en Supabase.
do $$ declare r text; begin foreach r in array array['anon','authenticated','service_role'] loop if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;

create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid',true),'')::uuid $$;
grant usage on schema auth to public;
create schema storage; grant usage on schema storage to public;
create table storage.buckets(id text primary key,name text,public bool,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text, primary key(bucket_id,name)); alter table storage.objects enable row level security; grant select,insert on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:cardinality(string_to_array(name,'/'))-1] $$;
create schema vault; create table vault.s(id uuid default gen_random_uuid(), v text);
create function vault.create_secret(a text,b text) returns uuid language sql as $$ insert into vault.s(v) values(a) returning id $$;
create function vault.update_secret(a uuid,b text) returns void language sql as $$ update vault.s set v=b where id=a $$;
grant usage on schema public to anon,authenticated;
create schema if not exists extensions; grant usage on schema extensions to public;
