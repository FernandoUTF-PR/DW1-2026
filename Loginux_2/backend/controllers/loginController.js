const bcrypt = require('bcrypt');
const db = require('../database.js');
const crypto = require('crypto');
const tls = require('tls');

// 🔹 ETAPA 1: Verifica se o e-mail existe e retorna o nome
exports.verificarEmail = async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const sql = 'SELECT nome_pessoa FROM pessoa WHERE email_pessoa = $1';

    try {
        const result = await db.query(sql, [email]);

        if (result.rows.length > 0) {
            return res.json({
                status: 'existe',
                nome: result.rows[0].nome_pessoa
            });
        }

        res.json({ status: 'nao_encontrado' });
    } catch (err) {
        console.error('Erro em verificarEmail:', err);
        res.status(500).json({ status: 'erro', mensagem: err.message });
    }
};

// 🔹 ETAPA 2: Valida a senha, busca papéis (cliente/funcionario/gerente) e cria cookie
exports.verificarSenha = async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const senha = String(req.body?.senha || '');

    const sqlPessoa = `
        SELECT id_pessoa, nome_pessoa, senha_pessoa 
        FROM pessoa 
        WHERE email_pessoa = $1
    `;

    try {
        const resultPessoa = await db.query(sqlPessoa, [email]);

        if (resultPessoa.rows.length === 0) {
            return res.json({ status: 'senha_incorreta' });
        }

        const { id_pessoa, nome_pessoa, senha_pessoa } = resultPessoa.rows[0];
        const senhaBanco = senha_pessoa || '';

        const senhaValida = /^\$2[aby]\$/.test(senhaBanco)
            ? await bcrypt.compare(senha, senhaBanco)
            : false;

        if (!senhaValida) {
            return res.json({ status: 'senha_incorreta' });
        }

        // Busca os papéis do usuário no banco
        const sqlPapeis = `
            SELECT pa.nome_papel
            FROM pessoa_papel pp
            INNER JOIN papel pa ON pp.id_papel = pa.id_papel
            WHERE pp.id_pessoa = $1
        `;
        const resultPapeis = await db.query(sqlPapeis, [id_pessoa]);
        const papeis = resultPapeis.rows.map(r => r.nome_papel);

        const dadosSessao = JSON.stringify({
            id_pessoa,
            nome: nome_pessoa,
            papeis
        });

        res.cookie('usuarioLogado', dadosSessao, {
            sameSite: 'Lax',
            secure: false,
            httpOnly: true,
            path: '/',
            maxAge: 24 * 60 * 60 * 1000,
        });

        return res.json({
            status: 'ok',
            id_pessoa,
            nome: nome_pessoa,
            papeis
        });

    } catch (err) {
        console.error('Erro ao verificar senha:', err);
        return res.status(500).json({ status: 'erro', mensagem: err.message });
    }
};

// 🔹 Logout: remove o cookie
exports.logout = (req, res) => {
    res.clearCookie('usuarioLogado', {
        sameSite: 'Lax',
        secure: false,
        httpOnly: true,
        path: '/',
    });
    res.json({ status: 'deslogado' });
};

// 🔹 Verifica se o usuário está logado
exports.verificaSeUsuarioEstaLogado = (req, res) => {
    const cookieBruto = req.cookies?.usuarioLogado;

    if (!cookieBruto) {
        return res.json({ status: 'nao_logado' });
    }

    try {
        const sessao = JSON.parse(cookieBruto);
        if (!sessao || !sessao.id_pessoa) {
            return res.json({ status: 'nao_logado' });
        }
        return res.json({ status: 'ok', ...sessao });
    } catch {
        return res.json({ status: 'nao_logado' });
    }
};

// 🔹 ETAPA 3: Cadastro de nova pessoa (a trigger no Postgres já atribui papel 'cliente')
exports.criarPessoa = async (req, res) => {
    try {
        const nome_pessoa = String(req.body?.nome_pessoa || '').trim();
        const email_pessoa = String(req.body?.email_pessoa || '').trim().toLowerCase();
        const senha_pessoa = String(req.body?.senha_pessoa || '');

        if (!nome_pessoa || !email_pessoa || !senha_pessoa) {
            return res.status(400).json({
                error: 'Nome, email e senha são obrigatórios'
            });
        }

        const senhaHash = await bcrypt.hash(senha_pessoa, 10);

        const result = await db.query(
            `INSERT INTO pessoa (nome_pessoa, email_pessoa, senha_pessoa) 
             VALUES ($1, $2, $3) RETURNING id_pessoa, nome_pessoa, email_pessoa`,
            [nome_pessoa, email_pessoa, senhaHash]
        );

        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error('Erro ao criar pessoa:', error);
        if (error.code === '23505') {
            return res.status(400).json({ error: 'Este e-mail já está cadastrado.' });
        }
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
};

// Envio SMTP simples usando TLS implícito (porta 465), sem dependências adicionais.
async function enviarEmailRecuperacao(destinatario, codigo) {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT || 465);
    const usuario = process.env.SMTP_USER;
    const senha = process.env.SMTP_PASS;
    const remetente = process.env.SMTP_FROM || usuario;
    if (!host || !usuario || !senha || !remetente || port !== 465) {
        throw new Error('Configure SMTP_HOST, SMTP_PORT=465, SMTP_USER, SMTP_PASS e SMTP_FROM no arquivo .env.');
    }

    return new Promise((resolve, reject) => {
        const socket = tls.connect({ host, port, servername: host });
        let respostaBuffer = '';
        let estado = 0;
        let encerrado = false;
        const finalizar = erro => {
            if (encerrado) return;
            encerrado = true;
            socket.end();
            if (erro) reject(erro); else resolve();
        };
        const enviar = comando => socket.write(comando + '\r\n');
        const processarLinha = linha => {
            const match = linha.match(/^(\d{3})([ -])/);
            if (!match || match[2] === '-') return; // resposta SMTP multilinha
            const status = Number(match[1]);
            try {
                if (estado === 0 && status === 220) { estado = 1; enviar('EHLO loginux.local'); }
                else if (estado === 1 && status === 250) { estado = 2; enviar('AUTH LOGIN'); }
                else if (estado === 2 && status === 334) { estado = 3; enviar(Buffer.from(usuario).toString('base64')); }
                else if (estado === 3 && status === 334) { estado = 4; enviar(Buffer.from(senha).toString('base64')); }
                else if (estado === 4 && status === 235) { estado = 5; enviar(`MAIL FROM:<${remetente}>`); }
                else if (estado === 5 && status === 250) { estado = 6; enviar(`RCPT TO:<${destinatario}>`); }
                else if (estado === 6 && (status === 250 || status === 251)) { estado = 7; enviar('DATA'); }
                else if (estado === 7 && status === 354) {
                    estado = 8;
                    const assunto = '=?UTF-8?B?' + Buffer.from('Recuperação de senha - Loginux').toString('base64') + '?=';
                    const corpo = `Seu código de recuperação é: ${codigo}\r\n\r\nEle expira em 10 minutos. Se você não solicitou esta alteração, ignore este e-mail.`;
                    const mensagem = `From: ${remetente}\r\nTo: ${destinatario}\r\nSubject: ${assunto}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(corpo, 'utf8').toString('base64')}\r\n.`;
                    enviar(mensagem);
                }
                else if (estado === 8 && status === 250) { estado = 9; enviar('QUIT'); }
                else if (estado === 9 && status === 221) finalizar();
                else if (status >= 400) finalizar(new Error(`Falha no envio SMTP (${status}).`));
            } catch (erro) { finalizar(erro); }
        };
        socket.setTimeout(15000, () => finalizar(new Error('Tempo esgotado ao conectar ao servidor de e-mail.')));
        socket.on('error', finalizar);
        socket.on('data', dados => {
            respostaBuffer += dados.toString('utf8');
            const linhas = respostaBuffer.split(/\r?\n/);
            respostaBuffer = linhas.pop();
            linhas.forEach(processarLinha);
        });
    });
}

// Solicita código de uso único. A resposta não revela se o e-mail está cadastrado.
exports.solicitarRecuperacao = async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@gmail\.com$/i.test(email)) {
        return res.status(400).json({ error: 'Informe um endereço Gmail válido.' });
    }
    try {
        const pessoa = await db.query('SELECT id_pessoa FROM pessoa WHERE email_pessoa = $1', [email]);
        if (pessoa.rows.length) {
            const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
            const codigoHash = crypto.createHash('sha256').update(codigo).digest('hex');
            await db.query('DELETE FROM recuperacao_senha WHERE id_pessoa = $1', [pessoa.rows[0].id_pessoa]);
            await db.query(
                `INSERT INTO recuperacao_senha (id_pessoa, codigo_hash, expira_em)
                 VALUES ($1, $2, NOW() + INTERVAL '10 minutes')`,
                [pessoa.rows[0].id_pessoa, codigoHash]
            );
            try {
                await enviarEmailRecuperacao(email, codigo);
            } catch (emailError) {
                await db.query('DELETE FROM recuperacao_senha WHERE id_pessoa = $1', [pessoa.rows[0].id_pessoa]);
                console.error('Erro ao enviar e-mail de recuperação:', emailError.message);
                return res.status(503).json({ error: 'O serviço de e-mail não está configurado ou está indisponível. Configure o SMTP no backend.' });
            }
        }
        return res.json({ message: 'Se o endereço estiver cadastrado, você receberá um código de recuperação válido por 10 minutos.' });
    } catch (erro) {
        console.error('Erro ao solicitar recuperação:', erro);
        return res.status(500).json({ error: 'Não foi possível solicitar a recuperação agora.' });
    }
};

// Valida o código, limita tentativas e altera a senha com hash BCrypt.
exports.redefinirSenha = async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const codigo = String(req.body?.codigo || '').trim();
    const novaSenha = String(req.body?.novaSenha || '');
    if (!/^[^\s@]+@gmail\.com$/i.test(email) || !/^\d{6}$/.test(codigo) || novaSenha.length < 8) {
        return res.status(400).json({ error: 'Dados inválidos. Confira o e-mail, o código e use uma senha com pelo menos 8 caracteres.' });
    }
    const codigoHash = crypto.createHash('sha256').update(codigo).digest('hex');
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const encontrado = await client.query(
            `SELECT r.id_recuperacao, r.id_pessoa
             FROM recuperacao_senha r
             INNER JOIN pessoa p ON p.id_pessoa = r.id_pessoa
             WHERE p.email_pessoa = $1 AND r.codigo_hash = $2
               AND r.expira_em > NOW() AND r.utilizado = FALSE AND r.tentativas < 5
             FOR UPDATE`, [email, codigoHash]
        );
        if (!encontrado.rows.length) {
            await client.query(
                `UPDATE recuperacao_senha r SET tentativas = tentativas + 1
                 FROM pessoa p WHERE r.id_pessoa = p.id_pessoa AND p.email_pessoa = $1
                   AND r.utilizado = FALSE AND r.expira_em > NOW()`, [email]
            );
            await client.query('COMMIT');
            return res.status(400).json({ error: 'Código inválido, expirado ou com tentativas excedidas. Solicite outro código.' });
        }
        const senhaHash = await bcrypt.hash(novaSenha, 10);
        await client.query('UPDATE pessoa SET senha_pessoa = $1 WHERE id_pessoa = $2', [senhaHash, encontrado.rows[0].id_pessoa]);
        await client.query('UPDATE recuperacao_senha SET utilizado = TRUE WHERE id_recuperacao = $1', [encontrado.rows[0].id_recuperacao]);
        await client.query('COMMIT');
        return res.json({ status: 'ok', message: 'Senha redefinida com sucesso.' });
    } catch (erro) {
        await client.query('ROLLBACK');
        console.error('Erro ao redefinir senha:', erro);
        return res.status(500).json({ error: 'Não foi possível redefinir a senha.' });
    } finally {
        client.release();
    }
};
