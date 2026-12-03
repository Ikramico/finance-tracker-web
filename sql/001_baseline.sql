-- 001_baseline.sql
-- The schema the app had before the "other earning" change. Safe to run on a database that already has it.
-- (api/index.js also runs these on the first request, so running this by hand is optional.)

create table if not exists users(id serial primary key, u text unique, pw text, q text, a text);
create table if not exists ws(id serial primary key, uid int, name text, cfg text);
create table if not exists daily(ws int, d text, app text, rev double precision, web double precision, push double precision, primary key(ws, d, app));
create table if not exists led(id serial primary key, ws int, d text, cat text, amt double precision, note text, party text, link text);
create table if not exists base(ws int, d text, app text, rev double precision, primary key(ws, d, app));
create table if not exists tries(k text, t bigint);
alter table led add column if not exists grp text;
create table if not exists agency(id serial primary key, owner int, name text, cfg text);
create table if not exists agency_m(agency int, uid int, primary key(agency, uid));
create table if not exists agtx(id serial primary key, agency int, d text, type text, cat text, descr text, founder text, amt double precision, emp text, note text, src int);
create table if not exists agemp(id serial primary key, agency int, name text, desig text, started text, ended text, monthly double precision);
