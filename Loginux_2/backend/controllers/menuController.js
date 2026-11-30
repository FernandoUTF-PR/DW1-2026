const path = require('path');

exports.abrirMenu = (req, res) => {
    res.sendFile(path.join(__dirname, '../../frontend/menu.html'));
};

exports.logout = (req, res) => {
    res.clearCookie('usuarioLogado', {
        sameSite: 'Lax',
        secure: false,
        httpOnly: true,
        path: '/'
    });
    res.json({ status: 'deslogado' });
};
