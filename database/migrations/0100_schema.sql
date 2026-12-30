create table app.projects (id uuid primary key default uuidv7(), edition text not null check (edition in ('materials','quantum')), name text not null check (length(name) between 1 and 200), row_version int not null default 1,
  created_at timestamptz not null default clock_timestamp(), archived_at timestamptz, deleted_at timestamptz, purge_at timestamptz, check ((deleted_at is null) = (purge_at is null)));
create table app.structure_revisions (id uuid primary key default uuidv7(), project_id uuid not null references app.projects (id), parent_id uuid, sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'), canonical bytea not null,
  atom_count int not null check (atom_count between 1 and 32768), units text not null, original_sha256 text check (original_sha256 ~ '^[0-9a-f]{64}$'), original_redistributable boolean not null default true,
  created_at timestamptz not null default clock_timestamp(), unique (project_id, id), foreign key (project_id, parent_id) references app.structure_revisions (project_id, id));
create table app.recipe_revisions (id uuid primary key default uuidv7(), project_id uuid not null, structure_id uuid not null,
  action text not null, config bytea not null, config_sha256 text not null check (config_sha256 ~ '^[0-9a-f]{64}$'),
  inputs jsonb not null default '[]', estimate jsonb not null, memory_budget_mib int not null check (memory_budget_mib between 1 and 4096), created_at timestamptz not null default clock_timestamp(), unique (project_id, id),
  foreign key (project_id, structure_id) references app.structure_revisions (project_id, id));
create table app.studies (id uuid primary key default uuidv7(), project_id uuid not null references app.projects (id),
  kind text not null check (kind in ('sweep','bond_scan','vacancy')), plan jsonb not null, idempotency_key text not null unique check (length(idempotency_key) between 8 and 128),
  request_sha256 text not null, created_at timestamptz not null default clock_timestamp(), unique (project_id, id));
create table app.jobs (id uuid primary key default uuidv7(), project_id uuid not null, recipe_id uuid not null, study_id uuid,
  study_index int, idempotency_key text not null unique check (length(idempotency_key) between 8 and 128), request_sha256 text not null, created_at timestamptz not null default clock_timestamp(),
  foreign key (project_id, recipe_id) references app.recipe_revisions (project_id, id), foreign key (project_id, study_id) references app.studies (project_id, id));
create table app.attempts (id uuid primary key default uuidv7(), job_id uuid not null references app.jobs (id), attempt_no int not null,
  state text not null default 'queued' check (state in ('queued','starting','running','cancelling','finalizing','succeeded','failed','cancelled','interrupted','nonconverged')),
  seq bigint not null default 0, cancel_requested_at timestamptz, created_at timestamptz not null default clock_timestamp(),
  started_at timestamptz, finished_at timestamptz, engine_version text, worker_digest text, error_code text, validity text check (validity in ('accepted','partial','invalid')), wall_ms bigint, rss_peak_mib int,
  resume_of uuid references app.attempts (id), request_key text unique check (length(request_key) between 8 and 128), unique (job_id, attempt_no), check (not (state = 'succeeded' and cancel_requested_at is not null)),
  check (validity is distinct from 'accepted' or state = 'succeeded'), check (state not in ('failed','interrupted') or validity = 'invalid'));
create unique index attempts_one_live on app.attempts (job_id) where state in ('queued','starting','running','cancelling','finalizing');
create index attempts_queue on app.attempts (created_at, id) where state = 'queued';
create table app.events (attempt_id uuid not null references app.attempts (id), seq bigint not null, kind text not null check (kind in ('phase','metrics','warning','terminal')), at timestamptz not null default clock_timestamp(),
  body jsonb not null check (pg_column_size(body) <= 8192), primary key (attempt_id, seq));
create table app.artifacts (id uuid primary key default uuidv7(), attempt_id uuid not null references app.attempts (id), name text not null check (name ~ '^[A-Za-z0-9_.-]+$' and name not in ('.','..')), kind text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'), bytes bigint not null check (bytes >= 0), block_sha256 text[] not null, dtype text, shape bigint[], payload_offset int, units text,
  validity text not null check (validity in ('accepted','partial','invalid')), corrupt_at timestamptz, unique (attempt_id, name));
create index artifacts_sha on app.artifacts (sha256);
create table app.verifications (gate text not null, dataset_version text not null, input_sha256 text not null, engine_digest text not null,
  tolerance double precision not null, measured double precision, status text not null check (status in ('pass','fail','not_run')), citation text not null, primary key (gate, dataset_version, input_sha256, engine_digest));
create table app.comparisons (id uuid primary key default uuidv7(), attempt_ids uuid[] not null, result jsonb not null, created_at timestamptz not null default clock_timestamp());
create table app.exports (id uuid primary key default uuidv7(), attempt_ids uuid[] not null, idempotency_key text not null unique check (length(idempotency_key) between 8 and 128), request_sha256 text not null,
  state text not null default 'queued' check (state in ('queued','running','succeeded','failed','expired')), sha256 text, bytes bigint, expires_at timestamptz, attempts int not null default 0, error_code text,
  created_at timestamptz not null default clock_timestamp());
create table app.drafts (project_id uuid primary key references app.projects (id), body jsonb not null check (octet_length(body::text) <= 16777216),
  row_version int not null default 1, updated_at timestamptz not null default clock_timestamp());
create table app.preferences (id smallint primary key check (id = 1), value jsonb not null, row_version int not null default 1);
insert into app.preferences (id, value) values (1, '{"theme":"system","numberFormat":"auto"}');

create function app.revision_guard() returns trigger language plpgsql as $$
begin if tg_op = 'DELETE' and current_setting('bstudio.purge', true) = 'on' then return old; end if; raise exception 'revision is immutable' using errcode = '55000';
end $$;
create trigger structure_guard before update or delete on app.structure_revisions for each row execute function app.revision_guard();
create trigger recipe_guard before update or delete on app.recipe_revisions for each row execute function app.revision_guard();
create function app.attempt_guard() returns trigger language plpgsql as $$
begin if old.state in ('succeeded','failed','cancelled','interrupted','nonconverged') then raise exception 'terminal attempt is immutable' using errcode = '55000'; end if;
  if old.cancel_requested_at is not null and new.cancel_requested_at is distinct from old.cancel_requested_at then raise exception 'cancel cannot be withdrawn' using errcode = '55000'; end if; return new;
end $$;
create trigger attempt_guard before update on app.attempts for each row execute function app.attempt_guard();
