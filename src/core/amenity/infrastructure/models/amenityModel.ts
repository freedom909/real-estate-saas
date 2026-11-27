// FILE: src/core/amenity/infrastructure/models/amenityModel.ts

import { Model, DataTypes } from 'sequelize';
import { sequelize } from '@/infrastructure/config/seq';


class AmenityModel extends Model { public id!: string; public name!: string; public category!: string; }

AmenityModel.init({
  id: {
    type: DataTypes.UUID,
    primaryKey: true,
    allowNull: false,
  },

  name: {
    type: DataTypes.STRING,
    allowNull: false,
  },

  category: { // ✅ 改这里
    type: DataTypes.STRING,
    allowNull: false,
  },

}, {
  sequelize,
  tableName: 'amenities',
  timestamps: false,
});

export default AmenityModel;