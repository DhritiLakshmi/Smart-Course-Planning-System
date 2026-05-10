const http = require('http');
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const PORT = process.env.PORT || 3000;
const MONGO_URI = 'mongodb://127.0.0.1:27017';
const DB_NAME = 'smartPlanner';
const COLLECTION_NAME = 'schedules';

// MongoDB Client
const client = new MongoClient(MONGO_URI);
let db;

async function connectDB() {
    try {
        await client.connect();
        db = client.db(DB_NAME);
        console.log('Connected to MongoDB locally.');
    } catch (err) {
        console.error('Failed to connect to MongoDB:', err);
    }
}
connectDB();

// MIME Types for static files
const mimeTypes = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpg',
    '.pdf': 'application/pdf',
};

const server = http.createServer(async (req, res) => {
    // Enable CORS if needed (for development)
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    // Helper function to read request body
    const getBody = (req) => new Promise((resolve) => {
        let body = '';
        req.on('data', chunk => body += chunk.toString());
        req.on('end', () => resolve(body));
    });

    // API Route: POST /api/register
    if (req.method === 'POST' && req.url === '/api/register') {
        try {
            const body = await getBody(req);
            const data = JSON.parse(body);
            
            if (!data.email || !data.password || !data.name) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ success: false, message: 'Missing fields.' }));
            }

            const usersCollection = db.collection('users');
            const existingUser = await usersCollection.findOne({ email: data.email });
            
            if (existingUser) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ success: false, message: 'Email already exists.' }));
            }

            const result = await usersCollection.insertOne({
                name: data.name,
                email: data.email,
                password: data.password, // Plain text for simplicity in this project
                createdAt: new Date()
            });

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ 
                success: true, 
                message: 'Registration successful!',
                user: { id: result.insertedId, name: data.name, email: data.email }
            }));
        } catch (error) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Server error.' }));
        }
        return;
    }

    // API Route: POST /api/login
    if (req.method === 'POST' && req.url === '/api/login') {
        try {
            const body = await getBody(req);
            const data = JSON.parse(body);
            
            const usersCollection = db.collection('users');
            const user = await usersCollection.findOne({ email: data.email, password: data.password });
            
            if (user) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ 
                    success: true, 
                    message: 'Login successful!',
                    user: { id: user._id, name: user.name, email: user.email }
                }));
            } else {
                res.writeHead(401, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: 'Invalid credentials.' }));
            }
        } catch (error) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Server error.' }));
        }
        return;
    }

    // API Route: GET /api/user-schedules
    if (req.method === 'GET' && req.url.startsWith('/api/user-schedules')) {
        try {
            const urlObj = new URL(req.url, `http://${req.headers.host}`);
            const userId = urlObj.searchParams.get('userId');

            if (!userId) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ success: false, message: 'User ID required.' }));
            }

            const collection = db.collection(COLLECTION_NAME);
            const schedules = await collection.find({ userId: userId }).sort({ createdAt: 1 }).toArray();

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, schedules }));
        } catch (error) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Server error.' }));
        }
        return;
    }

    // API Route: POST /api/save-schedule
    if (req.method === 'POST' && req.url === '/api/save-schedule') {
        try {
            const body = await getBody(req);
            const data = JSON.parse(body);
            data.createdAt = new Date();

            if (db) {
                const collection = db.collection(COLLECTION_NAME);
                const result = await collection.insertOne(data);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, message: 'Schedule saved successfully!', id: result.insertedId }));
            } else {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: 'Database connection not available.' }));
            }
        } catch (error) {
            console.error('Error saving schedule:', error);
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Invalid data or server error.' }));
        }
        return;
    }

    // API Route: DELETE /api/delete-schedule
    if (req.method === 'DELETE' && req.url.startsWith('/api/delete-schedule')) {
        try {
            const urlObj = new URL(req.url, `http://${req.headers.host}`);
            const scheduleId = urlObj.searchParams.get('id');

            if (!scheduleId) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ success: false, message: 'Schedule ID required.' }));
            }

            if (!db) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ success: false, message: 'Database connection not available.' }));
            }

            const collection = db.collection(COLLECTION_NAME);
            const result = await collection.deleteOne({ _id: new ObjectId(scheduleId) });

            if (result.deletedCount === 1) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, message: 'Schedule deleted successfully.' }));
            } else {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: 'Schedule not found.' }));
            }
        } catch (error) {
            console.error('Error deleting schedule:', error);
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Server error or invalid ID format.' }));
        }
        return;
    }

    // Serve Static Files
    let filePath = '.' + req.url;
    if (filePath === './') {
        filePath = './index.html';
    }

    const extname = String(path.extname(filePath)).toLowerCase();
    const contentType = mimeTypes[extname] || 'application/octet-stream';

    fs.readFile(filePath, (error, content) => {
        if (error) {
            if (error.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/html' });
                res.end('<h1>404 Not Found</h1>', 'utf-8');
            } else {
                res.writeHead(500);
                res.end(`Server Error: ${error.code} ..\n`);
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        }
    });
});

server.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}/`);
});
