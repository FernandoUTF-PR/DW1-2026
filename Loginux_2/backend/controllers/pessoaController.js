const bcrypt = require('bcrypt');
const db = require('../database');

function erroBanco(res, erro, mensagem) {
    console.error(mensagem, erro);
    if (erro.code === '23505') return res.status(409).json({ error: 'CPF ou e-mail já cadastrado.' });
    if (erro.code === '23503') return res.status(400).json({ error: 'Relacionamento inválido.' });
    return res.status(500).json({ error: mensagem });
}

exports.listarPessoas = async (req, res) => {
    try {
        const result = await db.query(`
            SELECT id_pessoa, cpf_pessoa, nome_pessoa, data_nascimento_pessoa,
                   endereco_pessoa, email_pessoa
            FROM pessoa ORDER BY nome_pessoa
        `);
        res.json(result.rows);
    } catch (e) { erroBanco(res, e, 'Erro ao listar pessoas.'); }
};

exports.buscarPessoa = async (req, res) => {
    try {
        const result = await db.query(`
            SELECT id_pessoa, cpf_pessoa, nome_pessoa, data_nascimento_pessoa,
                   endereco_pessoa, email_pessoa
            FROM pessoa WHERE cpf_pessoa = $1
        `, [String(req.params.cpf).replace(/\D/g, '')]);
        if (!result.rowCount) return res.status(404).json({ error: 'Pessoa não encontrada.' });
        res.json(result.rows[0]);
    } catch (e) { erroBanco(res, e, 'Erro ao buscar pessoa.'); }
};

exports.criarPessoa = async (req, res) => {
    const { cpf_pessoa, nome_pessoa, email_pessoa, senha_pessoa, data_nascimento_pessoa, endereco_pessoa } = req.body;
    const cpf = String(cpf_pessoa || '').replace(/\D/g, '');
    if (cpf.length !== 11 || !nome_pessoa?.trim() || !email_pessoa?.trim() || !senha_pessoa) {
        return res.status(400).json({ error: 'CPF, nome, e-mail e senha são obrigatórios.' });
    }
    try {
        const hash = await bcrypt.hash(senha_pessoa, 10);
        const result = await db.query(`
            INSERT INTO pessoa (cpf_pessoa, nome_pessoa, email_pessoa, senha_pessoa, data_nascimento_pessoa, endereco_pessoa)
            VALUES ($1,$2,$3,$4,$5,$6)
            RETURNING id_pessoa, cpf_pessoa, nome_pessoa, email_pessoa
        `, [cpf, nome_pessoa.trim(), email_pessoa.trim().toLowerCase(), hash, data_nascimento_pessoa || null, endereco_pessoa || null]);
        res.status(201).json(result.rows[0]);
    } catch (e) { erroBanco(res, e, 'Erro ao cadastrar pessoa.'); }
};

exports.atualizarPessoa = async (req, res) => {
    const { nome_pessoa, email_pessoa, senha_pessoa, data_nascimento_pessoa, endereco_pessoa } = req.body;
    if (!nome_pessoa?.trim() || !email_pessoa?.trim()) return res.status(400).json({ error: 'Nome e e-mail são obrigatórios.' });
    try {
        const params = [nome_pessoa.trim(), email_pessoa.trim().toLowerCase(), data_nascimento_pessoa || null, endereco_pessoa || null, String(req.params.cpf).replace(/\D/g, '')];
        let sql = `UPDATE pessoa SET nome_pessoa=$1, email_pessoa=$2, data_nascimento_pessoa=$3, endereco_pessoa=$4`;
        if (senha_pessoa) {
            const hash = await bcrypt.hash(senha_pessoa, 10);
            params.push(hash);
            sql += `, senha_pessoa=$${params.length}`;
        }
        sql += ` WHERE cpf_pessoa=$5 RETURNING id_pessoa, cpf_pessoa, nome_pessoa, email_pessoa`;
        const result = await db.query(sql, params);
        if (!result.rowCount) return res.status(404).json({ error: 'Pessoa não encontrada.' });
        res.json(result.rows[0]);
    } catch (e) { erroBanco(res, e, 'Erro ao atualizar pessoa.'); }
};

exports.excluirPessoa = async (req, res) => {
    try {
        const result = await db.query('DELETE FROM pessoa WHERE cpf_pessoa=$1 RETURNING id_pessoa', [String(req.params.cpf).replace(/\D/g, '')]);
        if (!result.rowCount) return res.status(404).json({ error: 'Pessoa não encontrada.' });
        res.json({ status: 'ok' });
    } catch (e) { erroBanco(res, e, 'Erro ao excluir pessoa.'); }
};

exports.listarCargos = async (req, res) => {
    try { res.json((await db.query('SELECT id_cargo, nome_cargo FROM cargo ORDER BY nome_cargo')).rows); }
    catch (e) { erroBanco(res, e, 'Erro ao listar cargos.'); }
};

exports.buscarFuncionario = async (req, res) => {
    try {
        const r = await db.query(`SELECT f.* FROM funcionario f JOIN pessoa p ON p.id_pessoa=f.id_pessoa WHERE p.cpf_pessoa=$1`, [String(req.params.cpf).replace(/\D/g, '')]);
        if (!r.rowCount) return res.status(404).json({ error: 'Funcionário não encontrado.' });
        res.json({ ...r.rows[0], ehFuncionario: true });
    } catch (e) { erroBanco(res, e, 'Erro ao buscar funcionário.'); }
};

exports.salvarFuncionario = async (req, res) => {
    const { salario_funcionario, cargo_id_cargo, porcentagem_comissao_funcionario } = req.body;
    try {
        const pessoa = await db.query('SELECT id_pessoa FROM pessoa WHERE cpf_pessoa=$1', [String(req.params.cpf || req.body?.pessoa_cpf_pessoa).replace(/\D/g, '')]);
        if (!pessoa.rowCount) return res.status(404).json({ error: 'Pessoa não encontrada.' });
        const id = pessoa.rows[0].id_pessoa;
        const r = await db.query(`INSERT INTO funcionario (id_pessoa, salario_funcionario, cargo_id_cargo, porcentagem_comissao_funcionario)
            VALUES ($1,$2,$3,$4) ON CONFLICT (id_pessoa) DO UPDATE SET salario_funcionario=EXCLUDED.salario_funcionario, cargo_id_cargo=EXCLUDED.cargo_id_cargo, porcentagem_comissao_funcionario=EXCLUDED.porcentagem_comissao_funcionario RETURNING *`,
            [id, salario_funcionario ?? null, cargo_id_cargo ?? null, porcentagem_comissao_funcionario ?? null]);
        await db.query(`INSERT INTO pessoa_papel (id_pessoa,id_papel) SELECT $1,id_papel FROM papel WHERE nome_papel='funcionario' ON CONFLICT DO NOTHING`, [id]);
        res.status(200).json(r.rows[0]);
    } catch (e) { erroBanco(res, e, 'Erro ao salvar funcionário.'); }
};

exports.excluirFuncionario = async (req, res) => {
    try {
        const r = await db.query(`DELETE FROM funcionario f USING pessoa p WHERE f.id_pessoa=p.id_pessoa AND p.cpf_pessoa=$1 RETURNING f.id_pessoa`, [String(req.params.cpf).replace(/\D/g, '')]);
        if (!r.rowCount) return res.status(404).json({ error: 'Funcionário não encontrado.' });
        await db.query(`DELETE FROM pessoa_papel pp USING pessoa p, papel pa WHERE pp.id_pessoa=p.id_pessoa AND pp.id_papel=pa.id_papel AND p.cpf_pessoa=$1 AND pa.nome_papel='funcionario'`, [String(req.params.cpf).replace(/\D/g, '')]);
        res.json({ status: 'ok' });
    } catch (e) { erroBanco(res, e, 'Erro ao excluir funcionário.'); }
};

exports.buscarCliente = async (req, res) => {
    try {
        const r = await db.query(`SELECT c.* FROM cliente c JOIN pessoa p ON p.id_pessoa=c.id_pessoa WHERE p.cpf_pessoa=$1`, [String(req.params.cpf).replace(/\D/g, '')]);
        if (!r.rowCount) return res.status(404).json({ error: 'Cliente não encontrado.' });
        res.json({ ...r.rows[0], ehCliente: true });
    } catch (e) { erroBanco(res, e, 'Erro ao buscar cliente.'); }
};

exports.salvarCliente = async (req, res) => {
    const { renda_cliente, data_cadastro_cliente } = req.body;
    try {
        const pessoa = await db.query('SELECT id_pessoa FROM pessoa WHERE cpf_pessoa=$1', [String(req.params.cpf || req.body?.pessoa_cpf_pessoa).replace(/\D/g, '')]);
        if (!pessoa.rowCount) return res.status(404).json({ error: 'Pessoa não encontrada.' });
        const id = pessoa.rows[0].id_pessoa;
        const r = await db.query(`INSERT INTO cliente (id_pessoa, renda_cliente, data_cadastro_cliente)
            VALUES ($1,$2,COALESCE($3,CURRENT_DATE)) ON CONFLICT (id_pessoa) DO UPDATE SET renda_cliente=EXCLUDED.renda_cliente, data_cadastro_cliente=EXCLUDED.data_cadastro_cliente RETURNING *`,
            [id, renda_cliente ?? null, data_cadastro_cliente || null]);
        await db.query(`INSERT INTO pessoa_papel (id_pessoa,id_papel) SELECT $1,id_papel FROM papel WHERE nome_papel='cliente' ON CONFLICT DO NOTHING`, [id]);
        res.status(200).json(r.rows[0]);
    } catch (e) { erroBanco(res, e, 'Erro ao salvar cliente.'); }
};

exports.excluirCliente = async (req, res) => {
    try {
        const r = await db.query(`DELETE FROM cliente c USING pessoa p WHERE c.id_pessoa=p.id_pessoa AND p.cpf_pessoa=$1 RETURNING c.id_pessoa`, [String(req.params.cpf).replace(/\D/g, '')]);
        if (!r.rowCount) return res.status(404).json({ error: 'Cliente não encontrado.' });
        await db.query(`DELETE FROM pessoa_papel pp USING pessoa p, papel pa WHERE pp.id_pessoa=p.id_pessoa AND pp.id_papel=pa.id_papel AND p.cpf_pessoa=$1 AND pa.nome_papel='cliente'`, [String(req.params.cpf).replace(/\D/g, '')]);
        res.json({ status: 'ok' });
    } catch (e) { erroBanco(res, e, 'Erro ao excluir cliente.'); }
};
