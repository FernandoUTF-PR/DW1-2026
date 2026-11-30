const db = require('../database');

exports.criarPedido = async (req, res) => {
    const sessaoBruta = req.cookies?.usuarioLogado;
    let sessao;
    try { sessao = JSON.parse(sessaoBruta || 'null'); } catch { sessao = null; }

    if (!sessao?.id_pessoa) {
        return res.status(401).json({ erro: 'Faça login antes de finalizar o pedido.' });
    }

    const { nome_forma_pagamento, itens } = req.body || {};
    if (!Array.isArray(itens) || itens.length === 0) {
        return res.status(400).json({ erro: 'A sacola está vazia ou os itens são inválidos.' });
    }

    const agregados = new Map();
    for (const item of itens) {
        const id = Number(item.id_produto);
        const quantidade = Number(item.quantidade);
        if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(quantidade) || quantidade <= 0) {
            return res.status(400).json({ erro: 'Produto ou quantidade inválida.' });
        }
        agregados.set(id, (agregados.get(id) || 0) + quantidade);
    }

    const client = await db.connect();
    try {
        await client.query('BEGIN');

        const pagamento = await client.query(
            'SELECT id_forma_pagamento FROM forma_pagamento WHERE nome_forma_pagamento=$1 AND ativo_forma_pagamento=TRUE',
            [nome_forma_pagamento || 'Pix']
        );
        if (!pagamento.rowCount) throw new Error('Forma de pagamento inválida.');

        let total = 0;
        const itensValidados = [];
        for (const [id, quantidade] of agregados) {
            const produto = await client.query(
                `SELECT id_produto, preco_produto, quantidade_estoque
                 FROM produto WHERE id_produto=$1 AND ativo_produto=TRUE FOR UPDATE`,
                [id]
            );
            if (!produto.rowCount) throw new Error(`Produto ${id} não encontrado ou indisponível.`);
            const p = produto.rows[0];
            if (Number(p.quantidade_estoque) < quantidade) throw new Error(`Estoque insuficiente para o produto ${id}.`);
            const preco = Number(p.preco_produto);
            total += preco * quantidade;
            itensValidados.push({ id_produto: id, quantidade, preco_unitario: preco });
        }

        const pedido = await client.query(
            `INSERT INTO pedido (id_pessoa, id_forma_pagamento, status_pedido, valor_total)
             VALUES ($1,$2,'aguardando_pagamento',$3)
             RETURNING id_pedido, data_pedido, valor_total`,
            [sessao.id_pessoa, pagamento.rows[0].id_forma_pagamento, total]
        );

        for (const item of itensValidados) {
            await client.query(
                `INSERT INTO item_pedido (id_pedido,id_produto,quantidade,preco_unitario)
                 VALUES ($1,$2,$3,$4)`,
                [pedido.rows[0].id_pedido, item.id_produto, item.quantidade, item.preco_unitario]
            );
            await client.query(
                'UPDATE produto SET quantidade_estoque=quantidade_estoque-$1 WHERE id_produto=$2',
                [item.quantidade, item.id_produto]
            );
        }

        await client.query('COMMIT');
        return res.status(201).json({ status: 'ok', mensagem: 'Pedido registrado com sucesso!', pedido: pedido.rows[0] });
    } catch (erro) {
        await client.query('ROLLBACK');
        console.error('Erro ao registrar pedido:', erro);
        return res.status(400).json({ erro: erro.message || 'Erro ao processar pedido.' });
    } finally {
        client.release();
    }
};
