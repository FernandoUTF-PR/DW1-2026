require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const produtoRoutes = require('./routes/produtoRoutes');
const pessoaRoutes = require('./routes/pessoaRoutes');
const pedidoRoutes = require('./routes/pedidoRoutes');
const loginRoutes = require('./routes/loginRoutes');
const menuRoutes = require('./routes/menuRoutes');
const db = require('./database');

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use((req, res, next) => {
    const permitidas = ['http://localhost:3001', 'http://127.0.0.1:3001', 'http://localhost:5501', 'http://127.0.0.1:5501'];
    const origem = req.headers.origin;
    if (origem && permitidas.includes(origem)) {
        res.setHeader('Access-Control-Allow-Origin', origem);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
});

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

function obterSessao(req) {
    try { return JSON.parse(req.cookies?.usuarioLogado || 'null'); }
    catch { return null; }
}

function exigirLogin(req, res, next) {
    const sessao = obterSessao(req);
    if (!sessao?.id_pessoa) {
        if (req.path.endsWith('.html')) return res.redirect('/frontend/login/login.html');
        return res.status(401).json({ error: 'Não autenticado.' });
    }
    req.usuario = sessao;
    next();
}

function exigirEquipe(req, res, next) {
    const papeis = req.usuario?.papeis || [];
    if (!papeis.includes('gerente') && !papeis.includes('funcionario')) {
        return res.status(403).json({ error: 'Acesso restrito à equipe da padaria.' });
    }
    next();
}

app.get('/health/db', async (req, res) => {
    try {
        const resultado = await db.query('SELECT current_database() AS banco, NOW() AS horario');
        return res.status(200).json({ status: 'ok', banco: resultado.rows[0].banco });
    } catch (erro) {
        console.error('Falha ao consultar PostgreSQL:', erro.message);
        return res.status(503).json({ status: 'indisponivel', mensagem: 'Não foi possível conectar ao PostgreSQL.' });
    }
});

app.use('/login', loginRoutes);
app.use('/produto', produtoRoutes);
app.use('/pessoa', exigirLogin, exigirEquipe, pessoaRoutes);
app.use('/pedido', pedidoRoutes);
app.use('/menu', exigirLogin, menuRoutes);

// Páginas administrativas protegidas antes de servir arquivos estáticos.
app.use('/admin', exigirLogin, exigirEquipe);
app.use('/pessoa', exigirLogin, exigirEquipe);

app.use(express.static(path.join(__dirname, '../frontend')));
app.use('/imagens', express.static(path.join(__dirname, '../imagens')));

app.get('/', (req, res) => res.redirect('/frontend/menu.html'));

app.listen(PORT, () => {
    console.log(`Servidor rodando em http://localhost:${PORT}`);
});
