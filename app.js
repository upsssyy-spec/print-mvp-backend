const express = require('express');
const multer = require('multer');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const pdfParse = require('pdf-parse');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));

// 创建必要的文件夹
if (!fs.existsSync('./uploads')) {
  fs.mkdirSync('./uploads');
}

// 初始化数据库
const db = new sqlite3.Database('./print.db', (err) => {
  if (err) {
    console.error(err.message);
  }
  console.log('Connected to the print database.');
  // 创建订单表
  db.run(`CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    file_name TEXT,
    file_path TEXT,
    pages INTEGER,
    is_color INTEGER,
    is_double_sided INTEGER,
    count INTEGER,
    price REAL,
    status INTEGER DEFAULT 0, -- 0:待打印 1:打印中 2:已完成
    create_time INTEGER
  )`);
});

// 配置文件上传
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, './uploads')
  },
  filename: function (req, file, originalname) {
    // 生成唯一文件名，避免重名
    const ext = path.extname(file.originalname);
    const uniqueName = `${Date.now()}${ext}`;
    cb(null, uniqueName)
  }
});
const upload = multer({ 
  storage: storage,
  limits: { fileSize: 100 * 1024 * 1024 } // 限制100M
}).single('file');

// 文件上传接口
app.post('/api/upload', (req, res) => {
  upload(req, res, async function(err) {
    if (err) {
      return res.status(400).json({ code: -1, msg: '文件上传失败' });
    }
    
    const file = req.file;
    let pages = 1;
    
    // 如果是PDF，自动解析页数
    if (file.mimetype === 'application/pdf') {
      try {
        const data = await pdfParse(fs.readFileSync(file.path));
        pages = data.numpages;
      } catch(e) {
        pages = 1;
      }
    }
    
    res.json({
      code: 0,
      data: {
        file_name: file.originalname,
        file_path: file.filename,
        pages: pages
      }
    });
  });
});

// 创建订单接口
app.post('/api/order/create', (req, res) => {
  const { user_id, file_name, file_path, pages, is_color, is_double_sided, count, price } = req.body;
  const create_time = Date.now();
  
  db.run(`INSERT INTO orders (user_id, file_name, file_path, pages, is_color, is_double_sided, count, price, create_time) 
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [user_id || 'test_user', file_name, file_path, pages, is_color, is_double_sided, count, price, create_time],
    function(err) {
      if (err) {
        return res.status(400).json({ code: -1, msg: '创建订单失败' });
      }
      res.json({
        code: 0,
        data: {
          order_id: this.lastID,
          take_code: String(this.lastID).padStart(6, '0') // 生成6位取件码
        }
      });
    }
  );
});

// 获取订单列表接口（后台用）
app.get('/api/orders', (req, res) => {
  db.all(`SELECT * FROM orders ORDER BY create_time DESC`, [], (err, rows) => {
    if (err) {
      return res.status(400).json({ code: -1, msg: '获取订单失败' });
    }
    res.json({
      code: 0,
      data: rows.map(item => {
        // 格式化时间
        item.create_time_text = new Date(item.create_time).toLocaleString();
        // 格式化状态
        item.status_text = item.status === 0 ? '待打印' : item.status ===1 ? '打印中' : '已完成';
        // 格式化打印参数
        item.param_text = `${item.is_color ? '彩色' : '黑白'} ${item.is_double_sided ? '双面' : '单面'} ${item.count}份`;
        return item;
      })
    });
  });
});

// 下载文件接口
app.get('/api/download/:orderId', (req, res) => {
  const orderId = req.params.orderId;
  db.get(`SELECT file_name, file_path FROM orders WHERE id = ?`, [orderId], (err, row) => {
    if (err || !row) {
      return res.status(404).json({ code: -1, msg: '订单不存在' });
    }
    const file = path.join(__dirname, 'uploads', row.file_path);
    res.download(file, row.file_name);
  });
});

// 更新订单状态接口
app.post('/api/order/update', (req, res) => {
  const { order_id, status } = req.body;
  db.run(`UPDATE orders SET status = ? WHERE id = ?`, [status, order_id], function(err) {
    if (err) {
      return res.status(400).json({ code: -1, msg: '更新状态失败' });
    }
    res.json({ code: 0, msg: '更新成功' });
  });
});

app.listen(PORT, () => {
  console.log(`Backend server running on http://localhost:${PORT}`);
  console.log(`后台管理地址: http://localhost:${PORT}/admin`);
});
