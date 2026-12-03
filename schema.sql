-- =====================================================================
-- Skema database Leaderboard Piket Kelas (PostgreSQL / Neon)
-- Aman dijalankan berulang (IF NOT EXISTS / ON CONFLICT).
-- =====================================================================

-- Regu = hari piket (1=Senin ... 5=Jumat, sesuai ISO)
create table if not exists regu (
  id        serial primary key,
  nama_hari text not null unique,
  hari_iso  smallint not null unique check (hari_iso between 1 and 5)
);

create table if not exists anggota (
  id      serial primary key,
  nama    text not null,
  regu_id int  not null references regu(id),
  aktif   boolean not null default true,
  dibuat  timestamptz not null default now()
);
create index if not exists idx_anggota_regu on anggota(regu_id);

create table if not exists tugas (
  id     serial primary key,
  nama   text not null,
  poin   int  not null check (poin > 0),
  hari   smallint[] not null default '{1,2,3,4,5}',  -- hari berlaku (1=Senin..5=Jumat)
  aktif  boolean not null default true,
  urutan int not null default 0
);

create table if not exists pengaturan (
  kunci text primary key,
  nilai text not null
);

create table if not exists libur (
  tanggal    date primary key,
  keterangan text
);

-- Satu baris = satu hari piket yang sudah dinilai (1 tanggal = 1 piket)
create table if not exists piket (
  id             serial primary key,
  tanggal        date not null unique,
  regu_id        int  not null references regu(id),
  nilai_checklist double precision not null,
  jumlah_bolos   int  not null default 0,
  jumlah_izin    int  not null default 0,
  skor           double precision not null,
  catatan        text,
  dibuat_oleh    text,
  dibuat         timestamptz not null default now(),
  diubah         timestamptz not null default now()
);
create index if not exists idx_piket_regu_tanggal on piket(regu_id, tanggal);

-- Snapshot tugas saat piket dinilai (riwayat tidak berubah bila tugas diedit)
create table if not exists piket_tugas (
  id         serial primary key,
  piket_id   int not null references piket(id) on delete cascade,
  tugas_id   int not null references tugas(id) on delete restrict,
  tugas_nama text not null,
  poin       int  not null,
  status     text not null check (status in ('selesai','tidak','na'))
);
create index if not exists idx_piket_tugas_piket on piket_tugas(piket_id);
create index if not exists idx_piket_tugas_status on piket_tugas(status);

-- Kehadiran per anggota (HANYA terlihat admin)
create table if not exists piket_kehadiran (
  id           serial primary key,
  piket_id     int not null references piket(id) on delete cascade,
  anggota_id   int not null references anggota(id) on delete restrict,
  anggota_nama text not null,
  status       text not null check (status in ('hadir','izin','bolos')),
  unique (piket_id, anggota_id)
);
create index if not exists idx_kehadiran_piket on piket_kehadiran(piket_id);

create table if not exists log_perubahan (
  id          serial primary key,
  waktu       timestamptz not null default now(),
  admin_email text not null,
  aksi        text not null,
  entitas     text not null,
  detail      text not null
);
create index if not exists idx_log_waktu on log_perubahan(waktu desc);

create table if not exists admin (
  id            serial primary key,
  email         text not null unique,
  password_hash text not null,
  dibuat        timestamptz not null default now()
);

-- Rate limit login per IP
create table if not exists login_attempts (
  id    serial primary key,
  ip    text not null,
  waktu timestamptz not null default now()
);
create index if not exists idx_login_ip_waktu on login_attempts(ip, waktu);

-- ----------------------------- SEED ---------------------------------
insert into regu (nama_hari, hari_iso) values
  ('Senin',1),('Selasa',2),('Rabu',3),('Kamis',4),('Jumat',5)
on conflict do nothing;

insert into tugas (nama, poin, hari, urutan)
select * from (values
  ('Sapu lantai',          20, '{1,2,3,4,5}'::smallint[], 1),
  ('Pel lantai',           20, '{3,5}'::smallint[],       2),
  ('Buang sampah',         20, '{1,2,3,4,5}'::smallint[], 3),
  ('Hapus papan tulis',    15, '{1,2,3,4,5}'::smallint[], 4),
  ('Rapikan meja & kursi', 15, '{1,2,3,4,5}'::smallint[], 5),
  ('Siram tanaman',        10, '{1,2,3,4,5}'::smallint[], 6)
) as v(nama, poin, hari, urutan)
where not exists (select 1 from tugas);

insert into pengaturan (kunci, nilai) values ('penalti_bolos','10')
on conflict do nothing;
