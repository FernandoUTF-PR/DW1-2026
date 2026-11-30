const express = require('express');
const router = express.Router();
const c = require('../controllers/pessoaController');

router.get('/cargo', c.listarCargos);
router.get('/funcionario/:cpf', c.buscarFuncionario);
router.post('/funcionario', c.salvarFuncionario);
router.put('/funcionario/:cpf', c.salvarFuncionario);
router.delete('/funcionario/:cpf', c.excluirFuncionario);
router.get('/cliente/:cpf', c.buscarCliente);
router.post('/cliente', c.salvarCliente);
router.put('/cliente/:cpf', c.salvarCliente);
router.delete('/cliente/:cpf', c.excluirCliente);
router.get('/:cpf', c.buscarPessoa);
router.get('/', c.listarPessoas);
router.post('/', c.criarPessoa);
router.put('/:cpf', c.atualizarPessoa);
router.delete('/:cpf', c.excluirPessoa);

module.exports = router;
