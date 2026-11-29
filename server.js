const express = require("express");
const session = require("express-session");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const uploadDir = path.join(ROOT, "public", "uploads");
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(path.join(ROOT, "data"), { recursive: true });

const db = new Database(path.join(ROOT, "data", "deadspace.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  bio TEXT DEFAULT '',
  avatar TEXT DEFAULT '',
  theme TEXT DEFAULT 'black',
  status TEXT DEFAULT 'online',
  profile_bg TEXT DEFAULT '',
  profile_music TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  body TEXT DEFAULT '',
  image TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  body TEXT DEFAULT '',
  image TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(post_id) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS scraps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user INTEGER NOT NULL,
  to_user INTEGER NOT NULL,
  body TEXT DEFAULT '',
  image TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(from_user) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(to_user) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS friendships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  friend_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, friend_id),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(friend_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS follows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  follower_id INTEGER NOT NULL,
  following_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(follower_id, following_id),
  FOREIGN KEY(follower_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(following_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS blocked_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  blocked_id INTEGER NOT NULL,
  UNIQUE(user_id, blocked_id),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(blocked_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS communities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  description TEXT DEFAULT '',
  theme TEXT DEFAULT 'dark',
  banner TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS community_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  community_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(community_id, user_id),
  FOREIGN KEY(community_id) REFERENCES communities(id) ON DELETE CASCADE,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS community_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  community_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  body TEXT DEFAULT '',
  image TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(community_id) REFERENCES communities(id) ON DELETE CASCADE,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS albums (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  album_id INTEGER,
  file TEXT NOT NULL,
  caption TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(album_id) REFERENCES albums(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS songs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  is_public INTEGER DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS profile_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_user_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  body TEXT DEFAULT '',
  image TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(profile_user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS top8 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  friend_id INTEGER NOT NULL,
  position INTEGER NOT NULL,
  UNIQUE(user_id, friend_id),
  UNIQUE(user_id, position),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(friend_id) REFERENCES users(id) ON DELETE CASCADE
);
`);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safe = Date.now() + "-" + Math.random().toString(36).slice(2, 9) + ext;
      cb(null, safe);
    }
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /^(image\/(png|jpe?g|gif|webp)|image\/avif)$/i.test(file.mimetype);
    cb(ok ? null : new Error("Apenas imagens e GIFs são permitidos."), ok);
  }
});

app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || "deadspace-change-this-secret",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", maxAge: 1000 * 60 * 60 * 24 * 30 }
}));
app.use(express.static(path.join(ROOT, "public")));

const now = () => new Date().toISOString();
const clean = v => String(v ?? "").trim();
const publicUser = u => u ? ({
  id: u.id, username: u.username, email: u.email, bio: u.bio || "",
  avatar: u.avatar || "", theme: u.theme || "black",
  status: u.status || "online", profile_bg: u.profile_bg || "",
  profile_music: u.profile_music || "", created_at: u.created_at,
  online: Date.now() - new Date(u.last_seen).getTime() < 5 * 60 * 1000
}) : null;

function auth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: "Você precisa estar logado." });
  next();
}
function getUser(id) {
  return db.prepare("SELECT * FROM users WHERE id=?").get(id);
}
function deleteFile(rel) {
  if (!rel) return;
  const file = path.join(ROOT, "public", rel.replace(/^\/+/, ""));
  if (file.startsWith(uploadDir) && fs.existsSync(file)) {
    try { fs.unlinkSync(file); } catch {}
  }
}

app.post("/api/register", (req, res) => {
  try {
    const username = clean(req.body.username);
    const email = clean(req.body.email).toLowerCase();
    const password = String(req.body.password || "");
    const bio = clean(req.body.bio);
    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(username))
      return res.status(400).json({ error: "Usuário: 3–24 caracteres, letras, números, _ . ou -." });
    if (!/^\S+@\S+\.\S+$/.test(email))
      return res.status(400).json({ error: "E-mail inválido." });
    if (password.length < 6)
      return res.status(400).json({ error: "A senha precisa ter pelo menos 6 caracteres." });
    if (db.prepare("SELECT id FROM users WHERE username=? OR email=?").get(username, email))
      return res.status(409).json({ error: "Esse usuário ou e-mail já está cadastrado." });

    const hash = bcrypt.hashSync(password, 12);
    const info = db.prepare(`
      INSERT INTO users (username,password_hash,email,bio,theme,status,last_seen)
      VALUES (?,?,?,?,?,?,?)
    `).run(username, hash, email, bio, "black", "online", now());

    req.session.userId = info.lastInsertRowid;
    res.json({ ok: true, user: publicUser(getUser(info.lastInsertRowid)) });
  } catch (e) {
    res.status(500).json({ error: "Não foi possível criar a conta." });
  }
});

app.post("/api/login", (req, res) => {
  const username = clean(req.body.username);
  const password = String(req.body.password || "");
  const user = db.prepare("SELECT * FROM users WHERE username=? OR email=?").get(username, username.toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ error: "Usuário/e-mail ou senha incorretos." });
  db.prepare("UPDATE users SET last_seen=?, status='online' WHERE id=?").run(now(), user.id);
  req.session.userId = user.id;
  res.json({ ok: true, user: publicUser(getUser(user.id)) });
});

app.post("/api/logout", auth, (req, res) => {
  db.prepare("UPDATE users SET last_seen=? WHERE id=?").run(now(), req.session.userId);
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/me", (req, res) => {
  if (!req.session.userId) return res.json({ user: null });
  db.prepare("UPDATE users SET last_seen=? WHERE id=?").run(now(), req.session.userId);
  res.json({ user: publicUser(getUser(req.session.userId)) });
});

app.get("/api/users", (req, res) => {
  const q = clean(req.query.q);
  if (!q) return res.json({ users: [] });
  const users = db.prepare(`
    SELECT * FROM users
    WHERE username LIKE ? COLLATE NOCASE
    ORDER BY username COLLATE NOCASE LIMIT 30
  `).all(`%${q}%`).map(publicUser);
  res.json({ users });
});

app.get("/api/users/:username", (req, res) => {
  const user = db.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE").get(req.params.username);
  if (!user) return res.status(404).json({ error: "Perfil não encontrado." });
  res.json({ user: publicUser(user) });
});

app.put("/api/me/profile", auth, (req, res) => {
  const bio = clean(req.body.bio).slice(0, 1000);
  const theme = clean(req.body.theme) || "black";
  const bg = clean(req.body.profile_bg).slice(0, 500);
  const music = clean(req.body.profile_music).slice(0, 500);
  const status = clean(req.body.status).slice(0, 80);
  db.prepare(`
    UPDATE users SET bio=?, theme=?, profile_bg=?, profile_music=?, status=?, last_seen=?
    WHERE id=?
  `).run(bio, theme, bg, music, status || "online", now(), req.session.userId);
  res.json({ user: publicUser(getUser(req.session.userId)) });
});

app.post("/api/me/background", auth, upload.single("image"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Escolha uma imagem ou GIF para o fundo." });
  const user = getUser(req.session.userId);
  if (user.profile_bg && user.profile_bg.startsWith("/uploads/")) deleteFile(user.profile_bg);
  const rel = "/uploads/" + req.file.filename;
  db.prepare("UPDATE users SET profile_bg=?, last_seen=? WHERE id=?").run(rel, now(), user.id);
  res.json({ user: publicUser(getUser(user.id)) });
});

app.post("/api/me/avatar", auth, upload.single("image"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Envie uma imagem ou GIF." });
  const user = getUser(req.session.userId);
  deleteFile(user.avatar);
  const rel = "/uploads/" + req.file.filename;
  db.prepare("UPDATE users SET avatar=?, last_seen=? WHERE id=?").run(rel, now(), user.id);
  res.json({ user: publicUser(getUser(user.id)) });
});

app.delete("/api/me", auth, (req, res) => {
  const user = getUser(req.session.userId);
  if (user.avatar) deleteFile(user.avatar);
  db.prepare("DELETE FROM users WHERE id=?").run(user.id);
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/posts", auth, (_req, res) => {
  const posts = db.prepare(`
    SELECT p.*, u.username, u.avatar
    FROM posts p JOIN users u ON u.id=p.user_id
    ORDER BY p.id DESC LIMIT 80
  `).all().map(p => ({
    ...p,
    user: { id:p.user_id, username:p.username, avatar:p.avatar },
    comments: db.prepare(`
      SELECT c.*, u.username, u.avatar FROM comments c JOIN users u ON u.id=c.user_id
      WHERE c.post_id=? ORDER BY c.id ASC
    `).all(p.id).map(c => ({...c, user:{id:c.user_id,username:c.username,avatar:c.avatar}}))
  }));
  res.json({ posts });
});

app.post("/api/posts", auth, upload.single("image"), (req, res) => {
  const body = clean(req.body.body);
  const image = req.file ? "/uploads/" + req.file.filename : "";
  if (!body && !image) return res.status(400).json({ error: "Escreva algo ou envie uma imagem/GIF." });
  const info = db.prepare("INSERT INTO posts(user_id,body,image) VALUES(?,?,?)").run(req.session.userId, body, image);
  res.json({ ok:true, id:info.lastInsertRowid });
});

app.delete("/api/posts/:id", auth, (req, res) => {
  const post = db.prepare("SELECT * FROM posts WHERE id=?").get(req.params.id);
  if (!post) return res.status(404).json({ error:"Post não existe." });
  if (post.user_id !== req.session.userId) return res.status(403).json({ error:"Você só pode apagar seus próprios posts." });
  deleteFile(post.image);
  db.prepare("DELETE FROM posts WHERE id=?").run(post.id);
  res.json({ ok:true });
});

app.post("/api/posts/:id/comments", auth, upload.single("image"), (req, res) => {
  const body = clean(req.body.body);
  const image = req.file ? "/uploads/" + req.file.filename : "";
  if (!body && !image) return res.status(400).json({error:"Comentário vazio."});
  const post = db.prepare("SELECT id FROM posts WHERE id=?").get(req.params.id);
  if (!post) return res.status(404).json({error:"Post não encontrado."});
  db.prepare("INSERT INTO comments(post_id,user_id,body,image) VALUES(?,?,?,?)")
    .run(post.id, req.session.userId, body, image);
  res.json({ok:true});
});

app.delete("/api/comments/:id", auth, (req,res)=>{
  const c = db.prepare("SELECT * FROM comments WHERE id=?").get(req.params.id);
  if (!c) return res.status(404).json({error:"Comentário não existe."});
  if (c.user_id !== req.session.userId) return res.status(403).json({error:"Você só pode apagar seus comentários."});
  deleteFile(c.image);
  db.prepare("DELETE FROM comments WHERE id=?").run(c.id);
  res.json({ok:true});
});

app.get("/api/profile/:id", auth, (req,res)=>{
  const id = Number(req.params.id);
  const user = getUser(id);
  if (!user) return res.status(404).json({error:"Perfil não encontrado."});
  const photos = db.prepare("SELECT * FROM photos WHERE user_id=? ORDER BY id DESC").all(id);
  const albums = db.prepare("SELECT * FROM albums WHERE user_id=? ORDER BY id DESC").all(id).map(a=>({
    ...a, photos: db.prepare("SELECT * FROM photos WHERE album_id=? ORDER BY id DESC").all(a.id)
  }));
  const songs = db.prepare("SELECT * FROM songs WHERE user_id=? AND is_public=1 ORDER BY id DESC").all(id);
  const comments = db.prepare(`
    SELECT c.*, u.username, u.avatar FROM profile_comments c JOIN users u ON u.id=c.author_id
    WHERE c.profile_user_id=? ORDER BY c.id DESC LIMIT 50
  `).all(id).map(c=>({...c,user:{id:c.author_id,username:c.username,avatar:c.avatar}}));
  const friends = db.prepare(`
    SELECT u.* FROM friendships f JOIN users u ON u.id=f.friend_id
    WHERE f.user_id=? ORDER BY f.id DESC LIMIT 100
  `).all(id).map(publicUser);
  const top = db.prepare(`
    SELECT t.position,u.* FROM top8 t JOIN users u ON u.id=t.friend_id
    WHERE t.user_id=? ORDER BY t.position
  `).all(id).map(x=>({position:x.position,user:publicUser(x)}));
  const following = db.prepare("SELECT COUNT(*) n FROM follows WHERE follower_id=?").get(id).n;
  const followers = db.prepare("SELECT COUNT(*) n FROM follows WHERE following_id=?").get(id).n;
  const isFriend = req.session.userId !== id &&
    !!db.prepare("SELECT 1 FROM friendships WHERE user_id=? AND friend_id=?").get(req.session.userId,id);
  const followingMe = req.session.userId !== id &&
    !!db.prepare("SELECT 1 FROM follows WHERE follower_id=? AND following_id=?").get(req.session.userId,id);
  res.json({user:publicUser(user),photos,albums,songs,comments,friends,top,following,followers,isFriend,followingMe});
});

app.post("/api/friend/:id", auth, (req,res)=>{
  const target=Number(req.params.id);
  if (target===req.session.userId) return res.status(400).json({error:"Você não pode adicionar você mesmo."});
  if (!getUser(target)) return res.status(404).json({error:"Usuário não encontrado."});
  const exists=db.prepare("SELECT 1 FROM friendships WHERE user_id=? AND friend_id=?").get(req.session.userId,target);
  if (exists) {
    db.prepare("DELETE FROM friendships WHERE user_id=? AND friend_id=?").run(req.session.userId,target);
    db.prepare("DELETE FROM friendships WHERE user_id=? AND friend_id=?").run(target,req.session.userId);
  } else {
    db.prepare("INSERT OR IGNORE INTO friendships(user_id,friend_id) VALUES(?,?)").run(req.session.userId,target);
    db.prepare("INSERT OR IGNORE INTO friendships(user_id,friend_id) VALUES(?,?)").run(target,req.session.userId);
  }
  res.json({ok:true});
});

app.post("/api/follow/:id", auth, (req,res)=>{
  const target=Number(req.params.id);
  if(target===req.session.userId) return res.status(400).json({error:"Você não pode seguir você mesmo."});
  const x=db.prepare("SELECT 1 FROM follows WHERE follower_id=? AND following_id=?").get(req.session.userId,target);
  if(x) db.prepare("DELETE FROM follows WHERE follower_id=? AND following_id=?").run(req.session.userId,target);
  else db.prepare("INSERT OR IGNORE INTO follows(follower_id,following_id) VALUES(?,?)").run(req.session.userId,target);
  res.json({ok:true});
});

app.post("/api/block/:id", auth, (req,res)=>{
  const target=Number(req.params.id);
  const x=db.prepare("SELECT 1 FROM blocked_users WHERE user_id=? AND blocked_id=?").get(req.session.userId,target);
  if(x) db.prepare("DELETE FROM blocked_users WHERE user_id=? AND blocked_id=?").run(req.session.userId,target);
  else db.prepare("INSERT OR IGNORE INTO blocked_users(user_id,blocked_id) VALUES(?,?)").run(req.session.userId,target);
  res.json({ok:true});
});

app.post("/api/scraps/:id", auth, upload.single("image"), (req,res)=>{
  const target=Number(req.params.id), body=clean(req.body.body);
  if(!getUser(target)) return res.status(404).json({error:"Usuário não encontrado."});
  const image=req.file?"/uploads/"+req.file.filename:"";
  if(!body&&!image) return res.status(400).json({error:"Scrap vazio."});
  const x=db.prepare("INSERT INTO scraps(from_user,to_user,body,image) VALUES(?,?,?,?)")
    .run(req.session.userId,target,body,image);
  res.json({ok:true,id:x.lastInsertRowid});
});

app.get("/api/scraps/:id", auth, (req,res)=>{
  const id=Number(req.params.id);
  const scraps=db.prepare(`
    SELECT s.*, fu.username from_user_name, fu.avatar from_avatar,
           tu.username to_user_name, tu.avatar to_avatar
    FROM scraps s JOIN users fu ON fu.id=s.from_user JOIN users tu ON tu.id=s.to_user
    WHERE s.to_user=? ORDER BY s.id DESC LIMIT 100
  `).all(id);
  res.json({scraps});
});

app.delete("/api/scraps/:id", auth, (req,res)=>{
  const s=db.prepare("SELECT * FROM scraps WHERE id=?").get(req.params.id);
  if(!s) return res.status(404).json({error:"Scrap não existe."});
  if(s.from_user!==req.session.userId && s.to_user!==req.session.userId)
    return res.status(403).json({error:"Você não pode apagar esse scrap."});
  deleteFile(s.image);
  db.prepare("DELETE FROM scraps WHERE id=?").run(s.id);
  res.json({ok:true});
});

app.post("/api/profile-comments/:id", auth, upload.single("image"), (req,res)=>{
  const target=Number(req.params.id), body=clean(req.body.body);
  if(!getUser(target)) return res.status(404).json({error:"Perfil não encontrado."});
  const image=req.file?"/uploads/"+req.file.filename:"";
  if(!body&&!image) return res.status(400).json({error:"Comentário vazio."});
  db.prepare("INSERT INTO profile_comments(profile_user_id,author_id,body,image) VALUES(?,?,?,?)")
    .run(target,req.session.userId,body,image);
  res.json({ok:true});
});

app.delete("/api/profile-comments/:id", auth, (req,res)=>{
  const c=db.prepare("SELECT * FROM profile_comments WHERE id=?").get(req.params.id);
  if(!c) return res.status(404).json({error:"Comentário não existe."});
  if(c.author_id!==req.session.userId && c.profile_user_id!==req.session.userId)
    return res.status(403).json({error:"Sem permissão."});
  deleteFile(c.image);
  db.prepare("DELETE FROM profile_comments WHERE id=?").run(c.id);
  res.json({ok:true});
});

app.post("/api/albums", auth, (req,res)=>{
  const name=clean(req.body.name).slice(0,80);
  const description=clean(req.body.description).slice(0,500);
  if(!name) return res.status(400).json({error:"Dê um nome ao álbum."});
  const x=db.prepare("INSERT INTO albums(user_id,name,description) VALUES(?,?,?)").run(req.session.userId,name,description);
  res.json({ok:true,id:x.lastInsertRowid});
});

app.delete("/api/albums/:id", auth, (req,res)=>{
  const a=db.prepare("SELECT * FROM albums WHERE id=?").get(req.params.id);
  if(!a) return res.status(404).json({error:"Álbum não existe."});
  if(a.user_id!==req.session.userId) return res.status(403).json({error:"Você só pode apagar seus álbuns."});
  db.prepare("DELETE FROM albums WHERE id=?").run(a.id);
  res.json({ok:true});
});

app.post("/api/photos", auth, upload.single("image"), (req,res)=>{
  if(!req.file) return res.status(400).json({error:"Envie uma imagem/GIF."});
  const albumId=req.body.album_id ? Number(req.body.album_id) : null;
  if(albumId && !db.prepare("SELECT 1 FROM albums WHERE id=? AND user_id=?").get(albumId,req.session.userId))
    return res.status(403).json({error:"Álbum inválido."});
  const file="/uploads/"+req.file.filename;
  const x=db.prepare("INSERT INTO photos(user_id,album_id,file,caption) VALUES(?,?,?,?)")
    .run(req.session.userId,albumId,file,clean(req.body.caption).slice(0,300));
  res.json({ok:true,id:x.lastInsertRowid});
});

app.delete("/api/photos/:id", auth, (req,res)=>{
  const p=db.prepare("SELECT * FROM photos WHERE id=?").get(req.params.id);
  if(!p) return res.status(404).json({error:"Foto não existe."});
  if(p.user_id!==req.session.userId) return res.status(403).json({error:"Você só pode apagar suas fotos."});
  deleteFile(p.file);
  db.prepare("DELETE FROM photos WHERE id=?").run(p.id);
  res.json({ok:true});
});

app.get("/api/songs/:id", auth, (req,res)=>{
  const songs=db.prepare("SELECT * FROM songs WHERE user_id=? AND is_public=1 ORDER BY id DESC").all(req.params.id);
  res.json({songs});
});
app.post("/api/songs", auth, (req,res)=>{
  const title=clean(req.body.title).slice(0,120), url=clean(req.body.url).slice(0,500);
  const isPublic=req.body.is_public===false || req.body.is_public==="0" ? 0 : 1;
  if(!title||!url) return res.status(400).json({error:"Título e link são obrigatórios."});
  const x=db.prepare("INSERT INTO songs(user_id,title,url,is_public) VALUES(?,?,?,?)").run(req.session.userId,title,url,isPublic);
  res.json({ok:true,id:x.lastInsertRowid});
});
app.delete("/api/songs/:id", auth, (req,res)=>{
  const s=db.prepare("SELECT * FROM songs WHERE id=?").get(req.params.id);
  if(!s) return res.status(404).json({error:"Música não existe."});
  if(s.user_id!==req.session.userId) return res.status(403).json({error:"Você só pode apagar suas músicas."});
  db.prepare("DELETE FROM songs WHERE id=?").run(s.id);
  res.json({ok:true});
});

app.get("/api/communities", auth, (_req,res)=>{
  const communities=db.prepare(`
    SELECT c.*,u.username owner_name,
    (SELECT COUNT(*) FROM community_members m WHERE m.community_id=c.id) members
    FROM communities c JOIN users u ON u.id=c.owner_id
    ORDER BY c.id DESC
  `).all();
  res.json({communities});
});

app.post("/api/communities", auth, upload.single("banner"), (req,res)=>{
  const name=clean(req.body.name).slice(0,60), description=clean(req.body.description).slice(0,1000);
  const theme=clean(req.body.theme)||"dark";
  if(!name) return res.status(400).json({error:"Dê um nome para a comunidade."});
  try{
    const banner=req.file?"/uploads/"+req.file.filename:"";
    const x=db.prepare("INSERT INTO communities(owner_id,name,description,theme,banner) VALUES(?,?,?,?,?)")
      .run(req.session.userId,name,description,theme,banner);
    db.prepare("INSERT INTO community_members(community_id,user_id) VALUES(?,?)").run(x.lastInsertRowid,req.session.userId);
    res.json({ok:true,id:x.lastInsertRowid});
  }catch(e){ res.status(409).json({error:"Já existe uma comunidade com esse nome."}); }
});

app.get("/api/communities/:id", auth, (req,res)=>{
  const id=Number(req.params.id);
  const c=db.prepare(`
    SELECT c.*,u.username owner_name FROM communities c JOIN users u ON u.id=c.owner_id WHERE c.id=?
  `).get(id);
  if(!c) return res.status(404).json({error:"Comunidade não encontrada."});
  const members=db.prepare(`
    SELECT u.* FROM community_members m JOIN users u ON u.id=m.user_id
    WHERE m.community_id=? ORDER BY m.id
  `).all(id).map(publicUser);
  const posts=db.prepare(`
    SELECT p.*,u.username,u.avatar FROM community_posts p JOIN users u ON u.id=p.user_id
    WHERE p.community_id=? ORDER BY p.id DESC LIMIT 100
  `).all(id).map(p=>({...p,user:{id:p.user_id,username:p.username,avatar:p.avatar}}));
  const joined=!!db.prepare("SELECT 1 FROM community_members WHERE community_id=? AND user_id=?").get(id,req.session.userId);
  res.json({community:c,members,posts,joined});
});

app.post("/api/communities/:id/join", auth, (req,res)=>{
  const id=Number(req.params.id);
  if(!db.prepare("SELECT id FROM communities WHERE id=?").get(id)) return res.status(404).json({error:"Comunidade não existe."});
  const x=db.prepare("SELECT 1 FROM community_members WHERE community_id=? AND user_id=?").get(id,req.session.userId);
  if(x) db.prepare("DELETE FROM community_members WHERE community_id=? AND user_id=?").run(id,req.session.userId);
  else db.prepare("INSERT OR IGNORE INTO community_members(community_id,user_id) VALUES(?,?)").run(id,req.session.userId);
  res.json({ok:true});
});

app.delete("/api/communities/:id", auth, (req,res)=>{
  const c=db.prepare("SELECT * FROM communities WHERE id=?").get(req.params.id);
  if(!c) return res.status(404).json({error:"Comunidade não existe."});
  if(c.owner_id!==req.session.userId) return res.status(403).json({error:"Só o dono pode apagar a comunidade."});
  deleteFile(c.banner);
  db.prepare("DELETE FROM communities WHERE id=?").run(c.id);
  res.json({ok:true});
});

app.post("/api/communities/:id/posts", auth, upload.single("image"), (req,res)=>{
  const id=Number(req.params.id), body=clean(req.body.body);
  if(!db.prepare("SELECT id FROM communities WHERE id=?").get(id)) return res.status(404).json({error:"Comunidade não existe."});
  if(!db.prepare("SELECT 1 FROM community_members WHERE community_id=? AND user_id=?").get(id,req.session.userId))
    return res.status(403).json({error:"Entre na comunidade para postar."});
  const image=req.file?"/uploads/"+req.file.filename:"";
  if(!body&&!image) return res.status(400).json({error:"Post vazio."});
  db.prepare("INSERT INTO community_posts(community_id,user_id,body,image) VALUES(?,?,?,?)").run(id,req.session.userId,body,image);
  res.json({ok:true});
});

app.delete("/api/communities/posts/:id", auth, (req,res)=>{
  const p=db.prepare("SELECT * FROM community_posts WHERE id=?").get(req.params.id);
  if(!p) return res.status(404).json({error:"Post não existe."});
  const c=db.prepare("SELECT owner_id FROM communities WHERE id=?").get(p.community_id);
  if(p.user_id!==req.session.userId && c.owner_id!==req.session.userId) return res.status(403).json({error:"Sem permissão."});
  deleteFile(p.image);
  db.prepare("DELETE FROM community_posts WHERE id=?").run(p.id);
  res.json({ok:true});
});

app.post("/api/top8", auth, (req,res)=>{
  const friendId=Number(req.body.friend_id), position=Number(req.body.position);
  if(position<1||position>8) return res.status(400).json({error:"A posição deve ser de 1 a 8."});
  if(!db.prepare("SELECT 1 FROM friendships WHERE user_id=? AND friend_id=?").get(req.session.userId,friendId))
    return res.status(400).json({error:"Só amigos podem entrar no Top 8."});
  const current=db.prepare("SELECT id,friend_id FROM top8 WHERE user_id=? AND position=?").get(req.session.userId,position);
  const existing=db.prepare("SELECT id,position FROM top8 WHERE user_id=? AND friend_id=?").get(req.session.userId,friendId);
  const tx=db.transaction(()=>{
    if(current && current.friend_id!==friendId) db.prepare("DELETE FROM top8 WHERE id=?").run(current.id);
    if(existing && existing.position!==position) db.prepare("UPDATE top8 SET position=? WHERE id=?").run(position,existing.id);
    else if(!existing) db.prepare("INSERT INTO top8(user_id,friend_id,position) VALUES(?,?,?)").run(req.session.userId,friendId,position);
  });
  tx();
  res.json({ok:true});
});

app.delete("/api/top8/:friendId", auth, (req,res)=>{
  db.prepare("DELETE FROM top8 WHERE user_id=? AND friend_id=?").run(req.session.userId,Number(req.params.friendId));
  res.json({ok:true});
});

app.use((err, _req, res, _next) => {
  if (err && err.message) return res.status(400).json({error:err.message});
  res.status(500).json({error:"Erro interno."});
});

app.get("*", (_req,res)=>res.sendFile(path.join(ROOT,"public","index.html")));
app.listen(PORT,()=>console.log(`DEADSPACE rodando em http://localhost:${PORT}`));
