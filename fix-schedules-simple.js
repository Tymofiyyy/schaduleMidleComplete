// backend/fix-schedules-simple.js - Проста версія без складних функцій
const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  user: process.env.DB_USER || 'iot_user',
  host: process.env.DB_HOST || 'localhost',
  database: process.env.DB_NAME || 'iot_devices',
  password: process.env.DB_PASSWORD || 'Tomwoker159357',
  port: process.env.DB_PORT || 5432,
});

async function fixSchedules() {
  const client = await pool.connect();
  
  try {
    console.log('🔧 Simplifying schedules system...');
    
    // 1. Видаляємо всі функції та тригери
    await client.query('DROP TRIGGER IF EXISTS trigger_update_next_execution ON energy_schedules CASCADE');
    await client.query('DROP FUNCTION IF EXISTS update_next_execution() CASCADE');
    await client.query('DROP FUNCTION IF EXISTS calculate_next_execution CASCADE');
    
    console.log('✅ Old functions and triggers removed');
    
    // 2. Дозволяємо NULL для next_execution (без тригерів)
    await client.query(`
      ALTER TABLE energy_schedules 
      ALTER COLUMN next_execution DROP NOT NULL
    `);
    
    console.log('✅ next_execution can now be NULL');
    
    // 3. Додаємо простий тригер для updated_at
    await client.query(`
      CREATE OR REPLACE FUNCTION update_timestamp()
      RETURNS TRIGGER AS $$
      BEGIN
        NEW.updated_at := CURRENT_TIMESTAMP;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);
    
    await client.query(`
      CREATE TRIGGER trigger_update_timestamp
      BEFORE UPDATE ON energy_schedules
      FOR EACH ROW
      EXECUTE FUNCTION update_timestamp();
    `);
    
    console.log('✅ Simple timestamp trigger created');
    
    // 4. Тестуємо створення розкладу
    const test = await client.query(`
      INSERT INTO energy_schedules 
        (device_id, user_id, name, target_mode, hour, minute, repeat_type)
      VALUES 
        ('TEST_DEVICE', 1, 'Test Schedule', 'solar', 14, 30, 'daily')
      RETURNING *
    `);
    
    console.log('✅ Test schedule created:', test.rows[0].id);
    
    // Видаляємо тестовий запис
    await client.query(`DELETE FROM energy_schedules WHERE id = $1`, [test.rows[0].id]);
    
    console.log('✅ Test schedule removed');
    
    console.log('\n✅ Schedules system simplified successfully!');
    console.log('   next_execution will be calculated in Node.js code');
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  } finally {
    client.release();
    pool.end();
  }
}

console.log('🔧 Simplifying schedules...\n');
fixSchedules();